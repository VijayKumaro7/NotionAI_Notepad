import { trpc } from "@/lib/trpc";

/**
 * Whether an API server exists (static deploys have none). Uses public
 * `auth.me`, whose cache the router shares. Wait out `pending`.
 */
export function useServerPresence(): {
  pending: boolean;
  unreachable: boolean;
} {
  const me = trpc.auth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
    // Matches useAuth: every mount retrying a failed auth check would restart
    // the loading branch that unmounts the page that just mounted.
    retryOnMount: false,
  });

  return { pending: me.isPending, unreachable: me.isError };
}
