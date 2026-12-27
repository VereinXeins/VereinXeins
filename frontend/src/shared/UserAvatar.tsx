import Avatar from "@mui/material/Avatar";

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase() || "?";
}

export function UserAvatar({ name, size = 32 }: { name: string; size?: number }) {
  return (
    <Avatar sx={{ width: size, height: size, fontSize: size * 0.38, fontWeight: 600, color: "text.primary", bgcolor: "action.selected", border: 1, borderColor: "divider" }}>
      {initials(name)}
    </Avatar>
  );
}
