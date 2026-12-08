import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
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
