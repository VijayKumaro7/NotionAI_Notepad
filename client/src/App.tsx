import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Redirect, Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { useAuth } from "@/_core/hooks/useAuth";
import { isDemoSessionActive } from "@/lib/demoSession";
import { isLocalModeActive } from "@/lib/localMode";
import { BrandedLoader } from "./components/BrandedLoader";
import { CookieNotice } from "./components/CookieNotice";

/**
 * Routes load lazily. NotFound stays eager: fetching a chunk for it would
 * take longer than showing it.
 */
const NotesApp = lazy(() => import("@/pages/NotesApp"));
const Landing = lazy(() => import("@/pages/Landing"));
const Login = lazy(() => import("@/pages/Login"));
const SharedNoteView = lazy(() => import("@/pages/SharedNoteView"));
const SharedWithMe = lazy(() => import("@/pages/SharedWithMe"));
const Privacy = lazy(() => import("@/pages/Privacy"));

// EmailAction exports two components rather than a default, and lazy() wants a
// module whose default is the component — hence the unwrapping.
const VerifyEmail = lazy(() =>
  import("@/pages/EmailAction").then(module => ({
    default: module.VerifyEmail,
  }))
);
const ResetPassword = lazy(() =>
  import("@/pages/EmailAction").then(module => ({
    default: module.ResetPassword,
  }))
);

/**
 * / landing, /login (and second factor), /privacy, /app workspace (also
 * demo and local-only mode), /shared/:shareToken token-gated view, 404
 * fallback.
 */
function Router() {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return <BrandedLoader />;
  }

  return (
    <Switch>
      <Route path="/" component={Landing} />
      <Route path="/login">{() => <Login />}</Route>
      {/* The password-changed email links here. It was a 404, for the person
          in the one situation where they most need a page. */}
      <Route path="/forgot-password">
        {() => <Login initialMode="forgot" />}
      </Route>
      <Route path="/privacy" component={Privacy} />
      {/* Where the links in verification and reset email land. */}
      <Route path="/verify-email" component={VerifyEmail} />
      <Route path="/reset-password" component={ResetPassword} />
      {/* Static hosts and bookmarks commonly hit /index.html directly */}
      <Route path="/index.html">
        <Redirect to="/" />
      </Route>
      {/* A function child: Router does not re-render on navigation, so an
          inline ternary could mount a stale Redirect. */}
      <Route path="/app">
        {() =>
          isAuthenticated || isDemoSessionActive() || isLocalModeActive() ? (
            <NotesApp />
          ) : (
            <Redirect to="/" />
          )
        }
      </Route>
      <Route path="/shared/:shareToken" component={SharedNoteView} />
      <Route path="/note/:noteId" component={SharedNoteView} />
      <Route path="/shared-with-me" component={SharedWithMe} />
      <Route path="/404" component={NotFound} />
      {/* Final fallback route */}
      <Route component={NotFound} />
    </Switch>
  );
}

// Theme: pick defaultTheme and keep the index.css palette consistent. Pass
// `switchable` to allow toggling with `useTheme`.

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light" switchable>
        <TooltipProvider>
          <Toaster />
          {/* The same loader as session resolution, so a lazy page does not
              look different. */}
          <Suspense fallback={<BrandedLoader />}>
            <Router />
          </Suspense>
          {/* Outside Suspense so the notice is not held back by a loading
              chunk. */}
          <CookieNotice />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
