import Avatar from "@mui/material/Avatar";

function initials(name: string) {
  // Skips additions such as "(Vorstand)".
  const parts = name.split(/\s+/).filter((part) => /^\p{L}/u.test(part));
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase() || "?";
}

export function UserAvatar({ name, picture, size = 32 }: { name: string; picture?: string; size?: number }) {
  return (
    <Avatar src={picture} alt={name} sx={{ width: size, height: size, fontSize: size * 0.38, fontWeight: 600, color: "text.primary", bgcolor: "highlight" }}>
      {initials(name)}
    </Avatar>
  );
}
