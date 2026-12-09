import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    // Première lettre ou chiffre du mot : « DEV (globex-dev) » donne « DG », pas « D( ».
    .map((w) => w.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? "")
    .filter(Boolean)
    .slice(0, 2)
    .join("");
}

export function EntityAvatar({
  logo,
  name,
  size = "default",
  className,
}: {
  logo?: string | null;
  name: string;
  size?: "sm" | "default" | "lg";
  className?: string;
}) {
  return (
    <Avatar size={size} className={className}>
      {logo && <AvatarImage src={logo} alt={name} />}
      <AvatarFallback>{initials(name) || "?"}</AvatarFallback>
    </Avatar>
  );
}
