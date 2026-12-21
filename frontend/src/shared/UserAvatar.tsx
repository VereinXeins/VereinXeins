import Avatar from "@mui/material/Avatar";

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase() || "?";
}

export function UserAvatar({ name, size = 32 }: { name: string; size?: number }) {
  return (
    <Avatar sx={{ width: size, height: size, fontSize: size * 0.38, fontWeight: 600, color: "#d4d4d4", bgcolor: "#1a1a1a", border: "1px solid #2a2a2a" }}>
      {initials(name)}
    </Avatar>
  );
}
