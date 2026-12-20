import { Card, CardContent } from "@/components/ui/card";
import { Logo } from "@/components/Logo";

/** The one layout for a page that only has something to say: not found, a dead
 * link, sign in first. */
export function StatusPage({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="main"
      className="min-h-dvh w-full flex flex-col items-center justify-center gap-8 bg-background px-4 py-8"
    >
      <Logo size="md" variant="full" />
      <Card className="w-full max-w-md">
        <CardContent className="space-y-6">{children}</CardContent>
      </Card>
    </div>
  );
}
