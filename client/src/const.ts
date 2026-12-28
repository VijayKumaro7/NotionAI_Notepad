export { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";

// Sign-in goes through the server, which issues and checks the OAuth `state`.
export const getLoginUrl = () => {
  const oauthPortalUrl = import.meta.env.VITE_OAUTH_PORTAL_URL;
  const appId = import.meta.env.VITE_APP_ID;
  if (!oauthPortalUrl || !appId) {
    console.warn(
      "[Auth] VITE_OAUTH_PORTAL_URL / VITE_APP_ID are not configured — sign-in is unavailable."
    );
    return "#";
  }

  return "/api/oauth/start";
};
