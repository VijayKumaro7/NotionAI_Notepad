import { MAX_SYNC_PAYLOAD_CHARS } from "@shared/sync";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { waitMinutes } from "./_core/retryText";
import { sdk } from "./_core/sdk";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { emitAccessChanged } from "./accessEvents";
import * as db from "./db";
import * as backups from "./storage";
import { DEMO_RETENTION_MS, visitorHash } from "./demoLimit";
import { accountExportLimiter, backupLimiter } from "./rateLimit";
import { assertRoomForNote } from "./noteQuota";
import { QuotaExceededError } from "./quota";
import { AccountDeletionError } from "./accountDeletion";
import * as accountDeletion from "./accountDeletion";
import { MAX_PASSWORD_LENGTH } from "./password";
import { TwoFactorError } from "./twoFactor";
import * as twoFactor from "./twoFactor";
import { TemplateDraftError, draftBlanks } from "./templateDrafting";
import { ChatError, chatInput, runChat } from "./chat";
import { VoiceMemoError, transcribeMemo } from "./voiceMemo";
import { EmailAuthError } from "./emailAuth";
import * as emailAuth from "./emailAuth";
import { appUrl, isEmailConfigured, sendEmail } from "./email";
import { isGoogleConfigured } from "./googleAuth";
import { RecaptchaError, recaptchaSiteKey, verifyRecaptcha } from "./recaptcha";
import { clientAddress } from "./demoLimit";
import {
  completeSecondFactor,
  currentSessionId,
  currentSessionRowId,
  endSession,
  establishSession,
  rotateCurrentSession,
} from "./session";
import { revokeAll } from "./sessionStore";
import { record } from "./securityLog";
import { sessionManageLimiter } from "./rateLimit";
import * as collab from "./collab";
import { CollabError } from "./collab";

/** Expected failures, safe to show. */
const COLLAB_ERROR_STATUS = {
  forbidden: "FORBIDDEN",
  not_found: "NOT_FOUND",
  invalid_link: "NOT_FOUND",
  self_invite: "BAD_REQUEST",
  rate_limited: "TOO_MANY_REQUESTS",
} as const;

async function asCollabResult<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof CollabError) {
      throw new TRPCError({
        code: COLLAB_ERROR_STATUS[error.code],
        message: error.message,
      });
    }
    throw error;
  }
}

/** Expected failures, safe to show. */
function asTrpcError(error: unknown): never {
  if (error instanceof QuotaExceededError) {
    throw new TRPCError({
      code: "PAYLOAD_TOO_LARGE",
      message: error.message,
    });
  }

  if (error instanceof TwoFactorError) {
    throw new TRPCError({
      code:
        error.reason === "rate_limited" ? "TOO_MANY_REQUESTS" : "BAD_REQUEST",
      message: error.message,
      cause: error,
    });
  }

  if (error instanceof RecaptchaError) {
    throw new TRPCError({
      // Distinguishes a failed check from Google being unreachable.
      code:
        error.reason === "unavailable" ? "SERVICE_UNAVAILABLE" : "BAD_REQUEST",
      message: error.message,
      cause: error,
    });
  }

  if (error instanceof EmailAuthError) {
    throw new TRPCError({
      code:
        error.reason === "rate_limited"
          ? "TOO_MANY_REQUESTS"
          : error.reason === "unavailable"
            ? "SERVICE_UNAVAILABLE"
            : "BAD_REQUEST",
      message: error.message,
      cause: error,
    });
  }

  if (error instanceof ChatError) {
    throw new TRPCError({
      code:
        error.reason === "rate_limited"
          ? "TOO_MANY_REQUESTS"
          : error.reason === "not_found"
            ? "NOT_FOUND"
            : error.reason === "too_long"
              ? "BAD_REQUEST"
              : // Nobody is listening for this one — the caller hung up, which
                // is what cancelled means — but the code should still say what
                // happened rather than blaming the provider.
                error.reason === "cancelled"
                ? "CLIENT_CLOSED_REQUEST"
                : "SERVICE_UNAVAILABLE",
      message: error.message,
      cause: error,
    });
  }

  if (error instanceof VoiceMemoError) {
    throw new TRPCError({
      code:
        error.reason === "rate_limited"
          ? "TOO_MANY_REQUESTS"
          : error.reason === "too_large"
            ? "PAYLOAD_TOO_LARGE"
            : error.reason === "cancelled"
              ? "CLIENT_CLOSED_REQUEST"
              : "SERVICE_UNAVAILABLE",
      message: error.message,
      cause: error,
    });
  }

  if (error instanceof AccountDeletionError) {
    throw new TRPCError({
      code:
        error.reason === "rate_limited"
          ? "TOO_MANY_REQUESTS"
          : error.reason === "unavailable"
            ? "SERVICE_UNAVAILABLE"
            : "BAD_REQUEST",
      message: error.message,
      cause: error,
    });
  }

  // Same treatment: the message is written to be shown, and the reason is what
  // decides whether the UI offers a retry or tells someone to wait.
  if (error instanceof TemplateDraftError) {
    throw new TRPCError({
      code:
        error.reason === "rate_limited"
          ? "TOO_MANY_REQUESTS"
          : error.reason === "unknown_template"
            ? "NOT_FOUND"
            : error.reason === "cancelled"
              ? "CLIENT_CLOSED_REQUEST"
              : "SERVICE_UNAVAILABLE",
      message: error.message,
      cause: error,
    });
  }

  throw error;
}

/** Caps session endpoint writes. */
async function limitSessionManagement(userId: number): Promise<void> {
  const result = await sessionManageLimiter.check(`sessions:${userId}`);
  if (!result.allowed) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: "Too many requests. Try again shortly.",
    });
  }
}

/** A six-digit code or a recovery code, however the person typed it. */
const codeInput = z.object({
  code: z.string().min(6).max(32),
});

/** Optional here; verifyRecaptcha enforces it when configured. */
const recaptchaToken = z.string().max(4000).optional();

export const appRouter = router({
  // if you need to use socket.io, read and register route in server/_core/index.ts, all api should start with '/api/' so that the gateway can route correctly
  system: systemRouter,
  auth: router({
    /** List fields explicitly, so secrets on the users row are never sent. */
    me: publicProcedure.query(({ ctx }) =>
      ctx.user
        ? {
            id: ctx.user.id,
            name: ctx.user.name,
            email: ctx.user.email,
            loginMethod: ctx.user.loginMethod,
          }
        : null
    ),
    /**
     * Public, so a bad session can still be ended. Revokes before clearing
     * the cookie.
     */
    logout: publicProcedure.mutation(async ({ ctx }) => {
      const { userId } = await endSession(ctx.req, ctx.res, "signed_out");

      if (userId !== null) {
        await record(ctx.req, { userId, type: "sign_out" });
      }

      return {
        success: true,
      } as const;
    }),

    /** Scoped to the caller; token hashes not selected. */
    sessions: router({
      list: protectedProcedure.query(async ({ ctx }) => {
        const [rows, currentId] = await Promise.all([
          db.listActiveSessions(ctx.user.id),
          currentSessionRowId(ctx.req),
        ]);

        return rows.map(row => ({
          id: row.id,
          device: row.device,
          createdAt: row.createdAt,
          lastSeenAt: row.lastSeenAt,
          expiresAt: row.expiresAt,
          // Marked server-side, as the cookie is httpOnly.
          current: currentId !== null && row.id === currentId,
        }));
      }),

      /** Owner and id meet in one WHERE clause. */
      revoke: protectedProcedure
        .input(z.object({ sessionId: z.number().int().positive() }))
        .mutation(async ({ ctx, input }) => {
          await limitSessionManagement(ctx.user.id);

          const revoked = await db.revokeSessionForUser(
            ctx.user.id,
            input.sessionId,
            "revoked_by_user"
          );

          if (revoked === 0) {
            // Same answer for "already revoked" and "not yours". The caller
            // learns nothing about whether that id exists on another account.
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "That session is not active.",
            });
          }

          emitAccessChanged({ userId: ctx.user.id });

          await record(ctx.req, {
            userId: ctx.user.id,
            type: "session_revoked",
            detail: "by_user",
          });

          return { revoked } as const;
        }),

      /** Sign out everywhere else, keeping the tab this was pressed in. */
      revokeOthers: protectedProcedure.mutation(async ({ ctx }) => {
        await limitSessionManagement(ctx.user.id);

        const current = await currentSessionId(ctx.req);
        const revoked = await revokeAll(
          ctx.user.id,
          "revoked_all",
          current ?? undefined
        );

        await record(ctx.req, {
          userId: ctx.user.id,
          type: "sessions_revoked_all",
          detail: "by_user",
        });

        return { revoked } as const;
      }),
    }),

    /** Recent security activity on this account, newest first. */
    activity: protectedProcedure.query(({ ctx }) =>
      db.listSecurityEvents(ctx.user.id, 20)
    ),

    /** `pending_2fa` is readable without a session, for the /login page. */
    loginState: publicProcedure.query(async ({ ctx }) => {
      if (ctx.user) {
        return { status: "signed_in" as const, name: ctx.user.name };
      }

      const pending = await sdk.readPendingSession(ctx.req);
      if (pending) {
        return { status: "pending_2fa" as const, name: pending.name };
      }

      return { status: "signed_out" as const, name: null };
    }),

    /** So the page offers only methods that work. */
    methods: publicProcedure.query(() => ({
      email: isEmailConfigured(),
      google: isGoogleConfigured(),
      // Null when reCAPTCHA is off.
      recaptchaSiteKey: recaptchaSiteKey(),
    })),

    /** Public and rate limited in emailAuth.ts. */
    email: router({
      register: publicProcedure
        .input(
          z.object({
            email: z.string().email().max(320),
            password: z.string().min(1).max(400),
            name: z.string().max(120).optional(),
            recaptchaToken,
          })
        )
        .mutation(async ({ ctx, input }) => {
          // Checked before anything else runs, so a bot without a token costs
          // nothing beyond one call to Google.
          const { recaptchaToken: token, ...rest } = input;
          await verifyRecaptcha(token ?? "", clientAddress(ctx.req)).catch(
            asTrpcError
          );

          await emailAuth
            .register({ ...rest, origin: clientAddress(ctx.req) })
            .catch(asTrpcError);

          // Deliberately the same answer whether an account was created or the
          // address was already taken.
          return {
            message:
              "Check your inbox — if that address can be used, a confirmation link is on its way.",
          };
        }),

      signIn: publicProcedure
        .input(
          z.object({
            email: z.string().email().max(320),
            password: z.string().min(1).max(400),
            recaptchaToken,
          })
        )
        .mutation(async ({ ctx, input }) => {
          const { recaptchaToken: token, ...rest } = input;
          await verifyRecaptcha(token ?? "", clientAddress(ctx.req)).catch(
            asTrpcError
          );

          const user = await emailAuth
            .signIn({ ...rest, origin: clientAddress(ctx.req) })
            .catch(async error => {
              const reason =
                error instanceof EmailAuthError ? error.reason : null;

              // Record the account id if there is one, never the address.
              const userId =
                error instanceof EmailAuthError ? (error.userId ?? null) : null;
              await record(
                ctx.req,
                reason === "rate_limited"
                  ? { userId: null, type: "rate_limited" }
                  : {
                      userId,
                      type: "sign_in_failed",
                      detail:
                        reason === "unverified"
                          ? "unverified_email"
                          : "wrong_password",
                    }
              );

              return asTrpcError(error);
            });

          // Same helper the portal and Google callbacks use, so the two-step
          // gate applies identically however someone signed in.
          const { needsSecondFactor, destination } = await establishSession(
            ctx.req,
            ctx.res,
            user
          );

          return { needsSecondFactor, destination };
        }),

      verify: publicProcedure
        .input(z.object({ token: z.string().min(1).max(200) }))
        .mutation(async ({ ctx, input }) => {
          const userId = await emailAuth
            .verifyEmail(input.token)
            .catch(asTrpcError);

          await record(ctx.req, { userId, type: "email_verified" });
          return { success: true as const };
        }),

      requestPasswordReset: publicProcedure
        .input(z.object({ email: z.string().email().max(320), recaptchaToken }))
        .mutation(async ({ ctx, input }) => {
          // This sends mail to a caller-chosen address, so throttle it.
          const { recaptchaToken: token, ...rest } = input;
          await verifyRecaptcha(token ?? "", clientAddress(ctx.req)).catch(
            asTrpcError
          );

          await emailAuth.requestPasswordReset(rest).catch(asTrpcError);

          // No user id: it would reveal whether the account exists.
          await record(ctx.req, {
            userId: null,
            type: "password_reset_requested",
          });

          return {
            message:
              "If that address has an account, a reset link is on its way.",
          };
        }),

      resetPassword: publicProcedure
        .input(
          z.object({
            token: z.string().min(1).max(200),
            password: z.string().min(1).max(400),
          })
        )
        .mutation(async ({ input }) => {
          await emailAuth.resetPassword(input).catch(asTrpcError);
          return { success: true as const };
        }),
    }),

    twoFactor: router({
      /** Public; the pending cookie authorises it. */
      verifyLogin: publicProcedure
        .input(codeInput)
        .mutation(async ({ ctx, input }) => {
          const pending = await sdk.readPendingSession(ctx.req);
          if (!pending) {
            throw new TRPCError({
              code: "UNAUTHORIZED",
              message: "Your sign-in attempt expired. Start again.",
            });
          }

          const user = await db.getUserByOpenId(pending.openId);
          if (!user) {
            throw new TRPCError({
              code: "UNAUTHORIZED",
              message: "Your sign-in attempt expired. Start again.",
            });
          }

          const result = await twoFactor
            .verifySecondFactor(user.id, input.code)
            .catch(async error => {
              await record(ctx.req, {
                userId: user.id,
                type: "two_factor_failed",
              });
              return asTrpcError(error);
            });

          // Rotate the sid on 2FA success, against session fixation.
          await completeSecondFactor(ctx.req, ctx.res, {
            sid: pending.sid,
            openId: pending.openId,
            name: pending.name,
          });

          await record(ctx.req, {
            userId: user.id,
            type: "sign_in_succeeded",
            detail: result.usedRecoveryCode
              ? "recovery_code"
              : "two_factor_code",
          });

          return {
            success: true as const,
            usedRecoveryCode: result.usedRecoveryCode,
            recoveryCodesRemaining: await db.countUnusedRecoveryCodes(user.id),
          };
        }),

      status: protectedProcedure.query(({ ctx }) =>
        twoFactor.getStatus(ctx.user.id)
      ),

      /** Returns the secret to scan. Nothing is enforced until enable succeeds. */
      setup: protectedProcedure.mutation(({ ctx }) =>
        twoFactor.beginEnrollment(ctx.user).catch(asTrpcError)
      ),

      /** Confirms the secret and returns the recovery codes — shown once, here. */
      enable: protectedProcedure
        .input(codeInput)
        .mutation(({ ctx, input }) =>
          twoFactor
            .completeEnrollment(ctx.user.id, input.code)
            .catch(asTrpcError)
        ),

      disable: protectedProcedure
        .input(codeInput)
        .mutation(async ({ ctx, input }) => {
          await twoFactor.disable(ctx.user.id, input.code).catch(asTrpcError);
          return { success: true as const };
        }),

      regenerateRecoveryCodes: protectedProcedure
        .input(codeInput)
        .mutation(({ ctx, input }) =>
          twoFactor
            .regenerateRecoveryCodes(ctx.user.id, input.code)
            .catch(asTrpcError)
        ),
    }),
  }),

  /** Account deletion; rules in server/accountDeletion.ts. */
  account: router({
    /** Export only chats, the one readable data held server-side. */
    export: protectedProcedure.query(async ({ ctx }) => {
      const result = await accountExportLimiter.check(
        `account-export:${ctx.user.id}`
      );
      if (!result.allowed) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "Too many exports. Try again shortly.",
        });
      }

      return { chats: await db.exportChats(ctx.user.id) };
    }),

    /**
     * Requires the current password; revokes other sessions and rotates
     * this one.
     */
    changePassword: protectedProcedure
      .input(
        z.object({
          currentPassword: z.string().min(1).max(400),
          newPassword: z.string().min(1).max(400),
        })
      )
      .mutation(async ({ ctx, input }) => {
        await emailAuth
          .changePassword({
            user: ctx.user,
            currentPassword: input.currentPassword,
            newPassword: input.newPassword,
          })
          .catch(async error => {
            if (
              error instanceof EmailAuthError &&
              error.reason === "invalid_credentials"
            ) {
              await record(ctx.req, {
                userId: ctx.user.id,
                type: "sign_in_failed",
                detail: "wrong_password",
              });
            }
            return asTrpcError(error);
          });

        const sid = await currentSessionId(ctx.req);

        const revoked = await revokeAll(
          ctx.user.id,
          "password_changed",
          sid ?? undefined
        );

        if (sid) {
          await rotateCurrentSession(ctx.req, ctx.res, {
            sid,
            openId: ctx.user.openId,
            name: ctx.user.name,
          });
        }

        await record(ctx.req, {
          userId: ctx.user.id,
          type: "password_changed",
        });

        // Notify the account address; a failed send does not undo the change.
        if (ctx.user.email) {
          void sendEmail({
            to: ctx.user.email,
            subject: "Your password was changed",
            text: [
              "The password on your notes account was just changed.",
              "",
              revoked > 0
                ? `Every other signed-in device (${revoked}) was signed out.`
                : "No other devices were signed in.",
              "",
              "If this was not you, reset your password now — that signs out everything, including whoever did this.",
              "",
              appUrl("/forgot-password"),
            ].join("\n"),
          }).catch(error => {
            console.error("[Account] Password-change notice failed", error);
          });
        }

        return { success: true as const, otherSessionsRevoked: revoked };
      }),

    requirements: protectedProcedure.query(async ({ ctx }) => ({
      proof: await accountDeletion.requiredProof(ctx.user),
      confirmationPhrase: accountDeletion.CONFIRMATION_PHRASE,
      // Whether a password exists, which `proof` does not say.
      hasPassword: Boolean(ctx.user.passwordHash),
    })),

    delete: protectedProcedure
      .input(
        z.object({
          confirmation: z.string().max(200),
          code: z.string().max(32).optional(),
          password: z.string().max(MAX_PASSWORD_LENGTH).optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const summary = await accountDeletion
          .deleteAccount(ctx.user, input)
          .catch(asTrpcError);

        // Sessions are already gone; clear the cookie too.
        await endSession(ctx.req, ctx.res, "revoked_all");

        return summary;
      }),
  }),

  /** Paid APIs, so protected; prompts stay on the server. */
  ai: router({
    /** A null id means nothing was stored. */
    chat: protectedProcedure
      .input(chatInput)
      .mutation(async ({ ctx, input, signal }) => {
        try {
          // `signal` is the request's own, aborted by the node adapter when the
          // connection closes — which is what Stop in the chat box causes.
          return await runChat(ctx.user.id, input, signal);
        } catch (error) {
          asTrpcError(error);
        }
      }),

    /** Saved conversations, most recently used first. */
    chatConversations: protectedProcedure.query(({ ctx }) =>
      db.listChatConversations(ctx.user.id)
    ),

    chatHistory: protectedProcedure
      .input(z.object({ conversationId: z.number().int().positive() }))
      .query(async ({ ctx, input }) => {
        const messages = await db.getChatMessages(
          ctx.user.id,
          input.conversationId
        );
        if (!messages) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "That conversation is no longer available.",
          });
        }
        return messages;
      }),

    renameChat: protectedProcedure
      .input(
        z.object({
          conversationId: z.number().int().positive(),
          title: z.string().trim().min(1).max(200),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const renamed = await db.renameChatConversation(
          ctx.user.id,
          input.conversationId,
          input.title
        );
        if (!renamed) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "That conversation is no longer available.",
          });
        }
        return { success: true as const };
      }),

    deleteChat: protectedProcedure
      .input(z.object({ conversationId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const deleted = await db.deleteChatConversation(
          ctx.user.id,
          input.conversationId
        );
        if (!deleted) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "That conversation is no longer available.",
          });
        }
        return { success: true as const };
      }),

    transcribe: protectedProcedure
      .input(
        z.object({
          // Base64 JSON avoids upload middleware.
          audioBase64: z.string().min(1),
          mimeType: z
            .string()
            .max(100)
            .regex(/^audio\//, "Only audio recordings can be transcribed"),
        })
      )
      .mutation(async ({ ctx, input, signal }) => {
        try {
          return {
            text: await transcribeMemo(
              ctx.user.id,
              input.audioBase64,
              input.mimeType,
              signal
            ),
          };
        } catch (error) {
          asTrpcError(error);
        }
      }),
  }),

  templates: router({
    /** Protected because it spends money. */
    draftBlanks: protectedProcedure
      .input(
        z.object({
          templateId: z.string().max(64),
          brief: z
            .string()
            .trim()
            .min(1, "Say a little about the note")
            .max(2000),
        })
      )
      .mutation(async ({ ctx, input, signal }) => {
        try {
          return {
            values: await draftBlanks(
              ctx.user.id,
              input.templateId,
              input.brief,
              signal
            ),
          };
        } catch (error) {
          asTrpcError(error);
        }
      }),
  }),

  notes: router({
    list: protectedProcedure.query(({ ctx }) => db.getUserNotes(ctx.user.id)),

    create: protectedProcedure
      .input(
        z.object({
          title: z.string().min(1, "Title is required").max(255),
          content: z.string().max(60_000),
          tags: z.array(z.string().max(100)).max(50).optional(),
          clientId: z.string().max(128).optional(),
          order: z.number().int().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        await assertRoomForNote(ctx.user.id, input.clientId ?? null).catch(
          asTrpcError
        );
        return db.createNote({
          userId: ctx.user.id,
          title: input.title,
          content: input.content,
          tags: input.tags ? JSON.stringify(input.tags) : null,
          clientId: input.clientId ?? null,
          order: input.order ?? 0,
        });
      }),

    update: protectedProcedure
      .input(
        z.object({
          id: z.number().int(),
          title: z.string().min(1).max(255).optional(),
          content: z.string().max(60_000).optional(),
          tags: z.array(z.string().max(100)).max(50).optional(),
          order: z.number().int().optional(),
        })
      )
      .mutation(({ ctx, input }) => {
        const { id, tags, ...rest } = input;
        const patch: Record<string, unknown> = { ...rest };
        if (tags !== undefined) patch.tags = JSON.stringify(tags);
        return db.updateNote(id, ctx.user.id, patch);
      }),

    delete: protectedProcedure
      .input(z.object({ id: z.number().int() }))
      .mutation(async ({ ctx, input }) => {
        await db.softDeleteNote(input.id, ctx.user.id);
        // Everyone in the note's room is re-checked, not only the owner.
        emitAccessChanged({ noteId: input.id });
      }),

    // End-to-end encrypted sync: the payload is an opaque AES-GCM blob
    // encrypted client-side — the server never sees plaintext note content.
    push: protectedProcedure
      .input(
        z.object({
          clientId: z.string().min(1).max(128),
          payload: z.string().max(MAX_SYNC_PAYLOAD_CHARS).optional(),
          deleted: z.boolean().optional(),
          // The deleting device's clock, comparable with updatedAt.
          updatedAt: z.number().int().positive().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        if (input.deleted) {
          return db.softDeleteNoteByClientId(
            ctx.user.id,
            input.clientId,
            input.updatedAt
          );
        }
        if (!input.payload) {
          throw new Error("payload is required unless deleted is true");
        }
        await assertRoomForNote(ctx.user.id, input.clientId).catch(asTrpcError);
        return db.upsertNoteByClientId(
          ctx.user.id,
          input.clientId,
          input.payload
        );
      }),

    pull: protectedProcedure.query(async ({ ctx }) => {
      const rows = await db.getSyncedNotes(ctx.user.id);
      return rows
        .filter(row => row.clientId !== null)
        .map(row => ({
          clientId: row.clientId as string,
          payload: row.content,
          deleted: row.deletedAt !== null,
          serverUpdatedAt: row.updatedAt.getTime(),
        }));
    }),
  }),

  /**
   * Publishing stores a readable copy; every procedure authorizes against
   * the database.
   */
  collaboration: router({
    publish: protectedProcedure
      .input(
        z.object({
          clientId: z.string().min(1).max(128),
          title: z.string().max(255),
          content: z.string().max(200_000),
        })
      )
      .mutation(({ ctx, input }) =>
        asCollabResult(() =>
          collab.publishNote({ ...input, userId: ctx.user.id })
        )
      ),

    status: protectedProcedure
      .input(z.object({ clientId: z.string().min(1).max(128) }))
      .query(({ ctx, input }) =>
        collab.getStatusByClientId(ctx.user.id, input.clientId)
      ),

    document: protectedProcedure
      .input(z.object({ noteId: z.number().int().positive() }))
      .query(({ ctx, input }) =>
        asCollabResult(() => collab.getDocumentFor(input.noteId, ctx.user.id))
      ),

    /** Public: the link is the credential. Editing still needs an account. */
    byLink: publicProcedure
      .input(z.object({ token: z.string().min(1).max(64) }))
      .query(({ ctx, input }) =>
        asCollabResult(() =>
          collab.getDocumentByLink(input.token, ctx.user?.id ?? null)
        )
      ),

    sharedWithMe: protectedProcedure.query(({ ctx }) =>
      collab.listSharedWithMe(ctx.user.id)
    ),

    collaborators: protectedProcedure
      .input(z.object({ noteId: z.number().int().positive() }))
      .query(({ ctx, input }) =>
        asCollabResult(() =>
          collab.listCollaborators(input.noteId, ctx.user.id)
        )
      ),

    invite: protectedProcedure
      .input(
        z.object({
          noteId: z.number().int().positive(),
          email: z.string().email().max(320),
          role: z.enum(["editor", "viewer"]),
        })
      )
      .mutation(({ ctx, input }) =>
        asCollabResult(() =>
          collab.inviteCollaborator({ ...input, ownerId: ctx.user.id })
        )
      ),

    invitations: protectedProcedure
      .input(z.object({ noteId: z.number().int().positive() }))
      .query(({ ctx, input }) =>
        asCollabResult(() => collab.listInvitations(input.noteId, ctx.user.id))
      ),

    cancelInvitation: protectedProcedure
      .input(
        z.object({
          noteId: z.number().int().positive(),
          invitationId: z.number().int().positive(),
        })
      )
      .mutation(({ ctx, input }) =>
        asCollabResult(() =>
          collab.cancelInvitation({ ...input, ownerId: ctx.user.id })
        )
      ),

    myInvitations: protectedProcedure.query(({ ctx }) =>
      collab.listMyInvitations(ctx.user)
    ),

    acceptInvitation: protectedProcedure
      .input(z.object({ invitationId: z.number().int().positive() }))
      .mutation(({ ctx, input }) =>
        asCollabResult(() =>
          collab.acceptInvitation(ctx.user, input.invitationId)
        )
      ),

    declineInvitation: protectedProcedure
      .input(z.object({ invitationId: z.number().int().positive() }))
      .mutation(({ ctx, input }) =>
        asCollabResult(() =>
          collab.declineInvitation(ctx.user, input.invitationId)
        )
      ),

    setRole: protectedProcedure
      .input(
        z.object({
          noteId: z.number().int().positive(),
          userId: z.number().int().positive(),
          role: z.enum(["editor", "viewer"]),
        })
      )
      .mutation(({ ctx, input }) =>
        asCollabResult(() =>
          collab.setCollaboratorRole({ ...input, ownerId: ctx.user.id })
        )
      ),

    removeCollaborator: protectedProcedure
      .input(
        z.object({
          noteId: z.number().int().positive(),
          userId: z.number().int().positive(),
        })
      )
      .mutation(({ ctx, input }) =>
        asCollabResult(() =>
          collab.removeCollaborator({ ...input, ownerId: ctx.user.id })
        )
      ),

    createLink: protectedProcedure
      .input(
        z.object({
          noteId: z.number().int().positive(),
          role: z.enum(["editor", "viewer"]),
          expiresInDays: z.number().int().min(1).max(365).nullable(),
        })
      )
      .mutation(({ ctx, input }) =>
        asCollabResult(() =>
          collab.createShareLink({ ...input, ownerId: ctx.user.id })
        )
      ),

    links: protectedProcedure
      .input(z.object({ noteId: z.number().int().positive() }))
      .query(({ ctx, input }) =>
        asCollabResult(() => collab.listShareLinks(input.noteId, ctx.user.id))
      ),

    revokeLink: protectedProcedure
      .input(
        z.object({
          noteId: z.number().int().positive(),
          token: z.string().min(1).max(64),
        })
      )
      .mutation(({ ctx, input }) =>
        asCollabResult(() =>
          collab.revokeShareLink({ ...input, ownerId: ctx.user.id })
        )
      ),
  }),

  /** Demo deadlines by hashed visitor; "not tracked" when disabled. */
  demo: router({
    status: publicProcedure.query(async ({ ctx }) => {
      const hash = visitorHash(ctx.req);
      if (!hash) return { tracked: false as const };

      const session = await db.findDemoSession(hash);
      if (!session) return { tracked: true as const, expiresAt: null };

      return { tracked: true as const, expiresAt: session.expiresAt.getTime() };
    }),

    /** Existing records are returned as is, even expired. */
    start: publicProcedure
      .input(
        z.object({
          durationMs: z
            .number()
            .int()
            .positive()
            .max(24 * 60 * 60 * 1000),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const hash = visitorHash(ctx.req);
        if (!hash) return { tracked: false as const };

        const existing = await db.findDemoSession(hash);
        if (existing) {
          return {
            tracked: true as const,
            expiresAt: existing.expiresAt.getTime(),
          };
        }

        // Opportunistic cleanup keeps the retention promise without a cron.
        await db.purgeExpiredDemoSessions(
          new Date(Date.now() - DEMO_RETENTION_MS)
        );

        const created = await db.createDemoSession(
          hash,
          new Date(Date.now() + input.durationMs)
        );
        if (!created) return { tracked: false as const };

        return {
          tracked: true as const,
          expiresAt: created.expiresAt.getTime(),
        };
      }),
  }),

  // The payload is ciphertext.
  backups: router({
    // Lets the UI hide the feature instead of offering a button that errors.
    status: protectedProcedure.query(() => ({
      configured: backups.isBackupConfigured(),
    })),

    list: protectedProcedure.query(({ ctx }) =>
      backups.listBackups(ctx.user.id)
    ),

    create: protectedProcedure
      .input(z.object({ payload: z.string().min(1).max(20_000_000) }))
      .mutation(async ({ ctx, input }) => {
        const result = await backupLimiter.check(`backup:${ctx.user.id}`);
        if (!result.allowed) {
          throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: `Too many backups. Try again in ${waitMinutes(result.retryAfterMs)}.`,
          });
        }

        return backups.putBackup(ctx.user.id, input.payload).catch(asTrpcError);
      }),

    restore: protectedProcedure
      .input(z.object({ backupId: z.string().min(1).max(128) }))
      .query(({ ctx, input }) =>
        backups.getBackup(ctx.user.id, input.backupId)
      ),

    remove: protectedProcedure
      .input(z.object({ backupId: z.string().min(1).max(128) }))
      .mutation(({ ctx, input }) =>
        backups.deleteBackup(ctx.user.id, input.backupId)
      ),
  }),
});

export type AppRouter = typeof appRouter;
