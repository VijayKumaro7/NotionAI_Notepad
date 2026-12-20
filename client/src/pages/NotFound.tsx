import { usePageTitle } from "@/hooks/usePageTitle";
import { StatusPage } from "@/components/StatusPage";
import { FileQuestion, Home } from "lucide-react";
import { useLocation } from "wouter";

export default function NotFound() {
  usePageTitle("Page not found");
  const [, setLocation] = useLocation();

  const handleGoHome = () => {
    setLocation("/");
  };

  return (
    <StatusPage>
      <div className="text-center">
        <div className="flex justify-center mb-6">
          <div className="relative">
            <div className="absolute inset-0 bg-primary/10 rounded-full animate-pulse" />
            <FileQuestion className="relative h-16 w-16 text-primary" />
          </div>
        </div>

        <h1 className="text-4xl font-bold text-foreground mb-2">404</h1>

        <h2 className="text-xl font-semibold text-foreground mb-4">
          Page Not Found
        </h2>

        <p className="text-muted-foreground mb-8 leading-relaxed">
          Sorry, the page you are looking for doesn't exist.
          <br />
          It may have been moved or deleted.
        </p>

        <div
          id="not-found-button-group"
          className="flex flex-col sm:flex-row gap-3 justify-center"
        >
          <button onClick={handleGoHome} className="btn-notion">
            <Home className="w-4 h-4 mr-2" />
            Go Home
          </button>
        </div>
      </div>
    </StatusPage>
  );
}
