import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { LogoutButton } from "@/components/logout-button";

function getAvatarFallback(email?: string) {
  if (!email) return "U";
  return email.slice(0, 1).toUpperCase();
}

export async function AppHeader() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const avatarUrl =
    typeof user?.user_metadata?.avatar_url === "string"
      ? user.user_metadata.avatar_url
      : undefined;

  return (
    <header className="w-full border-b border-border/60">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4">
        <div className="flex items-center gap-4">
          <Link href="/" className="font-semibold tracking-tight">
            Supabase Storage
          </Link>
          <Link
            href="/"
            className="text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            Media
          </Link>
        </div>

        {user ? (
          <div className="flex items-center gap-3">
            <Avatar>
              <AvatarImage src={avatarUrl} alt={user.email ?? "User"} />
              <AvatarFallback>{getAvatarFallback(user.email)}</AvatarFallback>
            </Avatar>
            <LogoutButton />
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Button asChild size="sm">
              <Link href="/auth/login">Login</Link>
            </Button>
            <Button asChild size="sm" variant="ghost">
              <Link href="/auth/sign-up">Sign up</Link>
            </Button>
          </div>
        )}
      </div>
    </header>
  );
}
