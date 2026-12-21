import { alpha, createTheme } from "@mui/material/styles";

const accent = "#8b9cff";
const border = "#1f1f1f";
const surface = "#0b0b0b";
const raised = "#141414";

export const theme = createTheme({
  palette: {
    mode: "dark",
    primary: { main: accent, contrastText: "#000" },
    secondary: { main: "#ff8fab", contrastText: "#000" },
    success: { main: "#4ade80" },
    warning: { main: "#fbbf24" },
    error: { main: "#f87171" },
    info: { main: "#60a5fa" },
    background: { default: "#000", paper: surface },
    divider: border,
    text: { primary: "#ededed", secondary: "#a1a1a1", disabled: "#5c5c5c" },
  },
  shape: { borderRadius: 10 },
  typography: {
    fontFamily: '"Inter Variable", system-ui, sans-serif',
    h3: { fontWeight: 700, letterSpacing: "-0.03em" },
    h4: { fontWeight: 650, letterSpacing: "-0.02em" },
    h5: { fontWeight: 650, letterSpacing: "-0.015em" },
    h6: { fontWeight: 600, letterSpacing: "-0.01em" },
    button: { textTransform: "none", fontWeight: 600 },
    overline: { fontWeight: 600, letterSpacing: "0.08em" },
  },
  components: {
    MuiPaper: {
      styleOverrides: { root: { backgroundImage: "none" } },
    },
    MuiCard: {
      defaultProps: { variant: "outlined" },
      styleOverrides: { root: { backgroundColor: surface, borderColor: border, borderRadius: 14 } },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          borderRadius: 8,
          variants: [
            {
              props: { variant: "contained", color: "primary" },
              style: {
                backgroundColor: "#ededed",
                color: "#000",
                "&:hover": { backgroundColor: "#fff" },
                "&.Mui-disabled": { backgroundColor: raised, color: "#5c5c5c" },
              },
            },
          ],
        },
      },
    },
    MuiChip: {
      styleOverrides: { root: { fontWeight: 500 } },
    },
    MuiTableCell: {
      styleOverrides: {
        root: { borderColor: border },
        head: { color: "#7a7a7a", fontWeight: 600, fontSize: "0.72rem", textTransform: "uppercase", letterSpacing: "0.06em" },
      },
    },
    MuiTableRow: {
      styleOverrides: {
        root: { "&:last-child td": { borderBottom: 0 }, "&.MuiTableRow-hover:hover": { backgroundColor: alpha("#fff", 0.025) } },
      },
    },
    MuiDialog: {
      styleOverrides: { paper: { backgroundColor: surface, border: `1px solid ${border}`, borderRadius: 16 } },
    },
    MuiMenu: {
      styleOverrides: { paper: { backgroundColor: raised, border: `1px solid ${border}` } },
    },
    MuiDrawer: {
      styleOverrides: { paper: { backgroundColor: "#000", borderColor: border } },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          backgroundColor: surface,
          "& .MuiOutlinedInput-notchedOutline": { borderColor: "#2a2a2a" },
          "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: "#3a3a3a" },
        },
      },
    },
    MuiTooltip: {
      styleOverrides: { tooltip: { backgroundColor: raised, border: `1px solid ${border}`, fontSize: "0.75rem" } },
    },
  },
});
