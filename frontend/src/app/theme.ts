import { alpha, createTheme, darken, lighten } from "@mui/material/styles";

const navy = "#14203a";
const white = "#ffffff";
const goldOnLight = "#b8934f";
const goldOnDark = "#cbab6c";

// `ink` is the brand colour that contrasts with the canvas: navy on white, white on navy.
function brandPalette(ink: string, canvas: string, gold: string, paper: string, raised: string) {
  const inkColor = { main: ink, light: alpha(ink, 0.7), dark: alpha(ink, 0.85), contrastText: canvas };
  const goldColor = { main: gold, light: lighten(gold, 0.2), dark: darken(gold, 0.15), contrastText: navy };
  return {
    primary: inkColor,
    secondary: goldColor,
    success: inkColor,
    info: inkColor,
    error: inkColor,
    warning: goldColor,
    background: { default: canvas, paper },
    divider: alpha(ink, 0.16),
    text: { primary: ink, secondary: alpha(ink, 0.72), disabled: alpha(ink, 0.5) },
    action: {
      active: alpha(ink, 0.72),
      hover: alpha(ink, 0.05),
      selected: alpha(ink, 0.09),
      disabled: alpha(ink, 0.4),
      disabledBackground: alpha(ink, 0.12),
      focus: alpha(ink, 0.12),
    },
    Alert: Object.fromEntries(
      (["success", "info", "error", "warning"] as const).flatMap((severity) => {
        const accent = severity === "warning" ? gold : ink;
        return [
          [`${severity}Color`, ink],
          [`${severity}StandardBg`, alpha(accent, severity === "warning" ? 0.16 : 0.07)],
          [`${severity}IconColor`, accent],
        ];
      }),
    ),
    AppBar: { defaultBg: canvas, darkBg: canvas, darkColor: ink },
    Tooltip: { bg: raised },
  };
}

export const theme = createTheme({
  cssVariables: { colorSchemeSelector: "data-color-scheme" },
  colorSchemes: {
    light: { palette: brandPalette(navy, white, goldOnLight, white, white) },
    dark: { palette: brandPalette(white, navy, goldOnDark, lighten(navy, 0.04), lighten(navy, 0.08)) },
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
      styleOverrides: { root: { borderRadius: 14 } },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { borderRadius: 8 } },
    },
    MuiChip: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          fontWeight: 500,
          variants: [
            {
              // Gold text on white is below AA contrast, so only the outline carries the colour.
              props: { variant: "outlined", color: "warning" },
              style: { color: t.vars.palette.text.primary, borderColor: t.vars.palette.warning.main },
            },
          ],
        }),
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: ({ theme: t }) => ({ borderColor: t.vars.palette.divider }),
        head: ({ theme: t }) => ({
          color: t.vars.palette.text.secondary,
          fontWeight: 600,
          fontSize: "0.72rem",
          textTransform: "uppercase",
          letterSpacing: "0.06em",
        }),
      },
    },
    MuiTableRow: {
      styleOverrides: { root: { "&:last-child td": { borderBottom: 0 } } },
    },
    MuiDialog: {
      styleOverrides: { paper: ({ theme: t }) => ({ border: `1px solid ${t.vars.palette.divider}`, borderRadius: 16 }) },
    },
    MuiMenu: {
      styleOverrides: {
        paper: ({ theme: t }) => ({ backgroundColor: t.vars.palette.Tooltip.bg, border: `1px solid ${t.vars.palette.divider}` }),
      },
    },
    MuiDrawer: {
      styleOverrides: {
        paper: ({ theme: t }) => ({ backgroundColor: t.vars.palette.background.default, borderColor: t.vars.palette.divider }),
      },
    },
    MuiOutlinedInput: {
      styleOverrides: { root: ({ theme: t }) => ({ backgroundColor: t.vars.palette.background.paper }) },
    },
    MuiFormHelperText: {
      styleOverrides: { root: { "&.Mui-error": { fontWeight: 600 } } },
    },
    MuiTooltip: {
      styleOverrides: {
        tooltip: ({ theme: t }) => ({
          color: t.vars.palette.text.primary,
          border: `1px solid ${t.vars.palette.divider}`,
          fontSize: "0.75rem",
        }),
      },
    },
  },
});
