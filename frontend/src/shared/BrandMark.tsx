import VolunteerActivismIcon from "@mui/icons-material/VolunteerActivism";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

export function BrandMark({ size = 36, withName = true }: { size?: number; withName?: boolean }) {
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
      <Box
        sx={{
          width: size,
          height: size,
          borderRadius: size / 3.5 + "px",
          display: "grid",
          placeItems: "center",
          bgcolor: "primary.main",
          color: "#000",
          flexShrink: 0,
        }}
      >
        <VolunteerActivismIcon sx={{ fontSize: size * 0.55 }} />
      </Box>
      {withName && (
        <Typography variant="h6" component="span" sx={{ fontWeight: 700, letterSpacing: "-0.02em" }}>
          Ehrenamt
        </Typography>
      )}
    </Stack>
  );
}
