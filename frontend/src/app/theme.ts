import { deDE } from "@mui/material/locale";
import { alpha, createTheme, darken, lighten } from "@mui/material/styles";

declare module "@mui/material/styles" {
  type ChartSlot = { fill: string; text: string };
  interface Palette {
    board: string;
    chart: ChartSlot[];
    highlight: string;
    meter: string;
    raised: string;
  }
  interface PaletteOptions {
    board?: string;
    chart?: ChartSlot[];
    highlight?: string;
    meter?: string;
    raised?: string;
  }
}

const navy = "#14203a";
const white = "#ffffff";
const goldOnLight = "#b8934f";
const goldOnDark = "#cbab6c";

type Surfaces = { page: string; paper: string; raised: string };

// Neighbours, also the last and the first, are far enough apart in brightness to be told apart without seeing colours.
const chartOnLight = [
  { fill: navy, text: white },
  { fill: goldOnLight, text: navy },
  { fill: lighten(navy, 0.8), text: navy },
  { fill: darken(goldOnLight, 0.5), text: white },
  { fill: lighten(goldOnLight, 0.5), text: navy },
  { fill: lighten(navy, 0.35), text: white },
];
const chartOnDark = [
  { fill: white, text: navy },
  { fill: darken(goldOnDark, 0.18), text: navy },
  { fill: lighten(navy, 0.75), text: navy },
  { fill: darken(goldOnDark, 0.5), text: white },
  { fill: lighten(goldOnDark, 0.3), text: navy },
  { fill: lighten(navy, 0.45), text: navy },
];

// `ink` is the brand colour that contrasts with the canvas: navy on white, white on navy.
function brandPalette(ink: string, canvas: string, gold: string, meter: string, { page, paper, raised }: Surfaces) {
  const inkColor = { main: ink, light: alpha(ink, 0.7), dark: alpha(ink, 0.85), contrastText: canvas };
  const goldColor = { main: gold, light: lighten(gold, 0.15), dark: darken(gold, 0.08), contrastText: navy };
  return {
    common: { onBackground: ink },
    primary: inkColor,
    secondary: goldColor,
    success: inkColor,
    info: inkColor,
    error: inkColor,
    warning: goldColor,
    highlight: alpha(gold, 0.18),
    board: navy,
    meter,
    raised,
    background: { default: page, paper },
    divider: alpha(ink, 0.16),
    text: { primary: ink, secondary: alpha(ink, 0.78), disabled: alpha(ink, 0.64) },
    action: {
      active: alpha(ink, 0.78),
      hover: alpha(ink, 0.05),
      selected: alpha(ink, 0.11),
      disabled: alpha(ink, 0.5),
      disabledBackground: alpha(ink, 0.1),
      focus: alpha(ink, 0.14),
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
    Chip: { defaultBorder: alpha(ink, 0.32), defaultIconColor: alpha(ink, 0.78), defaultAvatarColor: ink },
    Tooltip: { bg: raised },
  };
}

export const theme = createTheme({
  cssVariables: { colorSchemeSelector: "data-color-scheme" },
  motion: { reducedMotion: "system" },
  colorSchemes: {
    light: {
      palette: {
        ...brandPalette(navy, white, goldOnLight, darken(goldOnLight, 0.2), {
          page: lighten(goldOnLight, 0.9),
          paper: white,
          raised: white,
        }),
        chart: chartOnLight,
      },
    },
    dark: {
      palette: {
        ...brandPalette(white, navy, goldOnDark, goldOnDark, {
          page: lighten(navy, 0.07),
          paper: lighten(navy, 0.13),
          raised: lighten(navy, 0.17),
        }),
        chart: chartOnDark,
      },
    },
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
    ...deDE.components,
    MuiPaper: {
      styleOverrides: { root: { backgroundImage: "none" } },
    },
    MuiCard: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: ({ theme: t }) => ({
          borderRadius: 14,
          boxShadow: `0 1px 2px ${alpha(navy, 0.08)}, 0 6px 20px ${alpha(navy, 0.07)}`,
          ...t.applyStyles("dark", { boxShadow: `0 0 0 1px ${alpha(white, 0.08)}` }),
        }),
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true, disableFocusRipple: true },
      styleOverrides: {
        root: ({ theme: t }) => ({
          borderRadius: 8,
          "&.Mui-focusVisible": { outline: `2px solid ${t.vars.palette.text.primary}`, outlineOffset: 2 },
          variants: [
            {
              props: { variant: "contained", color: "primary" },
              style: {
                "--variant-containedColor": t.vars.palette.secondary.contrastText,
                backgroundColor: t.vars.palette.secondary.main,
                "&:hover": { backgroundColor: t.vars.palette.secondary.light },
                "@media (hover: none)": { "&:hover": { backgroundColor: t.vars.palette.secondary.main } },
                // At full strength the navy ripple pushes the navy label below AA contrast.
                "& .MuiTouchRipple-root": { opacity: 0.4 },
              },
            },
          ],
        }),
      },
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
            {
              props: { variant: "outlined", color: "secondary" },
              style: { color: t.vars.palette.text.primary, borderColor: "transparent", backgroundColor: t.vars.palette.highlight },
            },
          ],
        }),
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: ({ theme: t }) => ({ borderColor: t.vars.palette.divider }),
        head: ({ theme: t }) => ({
          // Opaque, because rows scroll underneath.
          backgroundColor: t.vars.palette.background.paper,
          backgroundImage: `linear-gradient(${t.vars.palette.action.hover}, ${t.vars.palette.action.hover})`,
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
    MuiBackdrop: {
      styleOverrides: { root: { variants: [{ props: { invisible: false }, style: { backgroundColor: alpha(navy, 0.7) } }] } },
    },
    MuiDialog: {
      styleOverrides: {
        paper: ({ theme: t }) => ({
          border: `1px solid ${t.vars.palette.divider}`,
          borderRadius: 16,
          [t.breakpoints.down("sm")]: { margin: 12, width: "calc(100% - 24px)", maxHeight: "calc(100% - 24px)" },
          // Only the content scrolls; header and actions stay visible.
          "& > form": { display: "flex", flexDirection: "column", minHeight: 0 },
        }),
      },
    },
    MuiDialogActions: {
      styleOverrides: { root: ({ theme: t }) => ({ padding: t.spacing(2, 3), borderTop: `1px solid ${t.vars.palette.divider}` }) },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          textTransform: "none",
          "&.Mui-selected, &.Mui-selected:hover": { color: t.vars.palette.text.primary, backgroundColor: t.vars.palette.highlight },
        }),
      },
    },
    MuiSwitch: {
      defaultProps: { color: "secondary" },
      styleOverrides: {
        switchBase: ({ theme: t }) => ({
          variants: [{ props: { color: "secondary" }, style: { "&.Mui-checked:not(.Mui-disabled)": { color: t.vars.palette.meter } } }],
        }),
      },
    },
    MuiCheckbox: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          variants: [{ props: { color: "secondary" }, style: { "&.Mui-checked:not(.Mui-disabled)": { color: t.vars.palette.meter } } }],
        }),
      },
    },
    MuiInputBase: {
      styleOverrides: { input: { "&::placeholder": { opacity: 0.64 } } },
    },
    MuiMenu: {
      styleOverrides: {
        paper: ({ theme: t }) => ({ backgroundColor: t.vars.palette.Tooltip.bg, border: `1px solid ${t.vars.palette.divider}` }),
      },
    },
    MuiSnackbarContent: {
      styleOverrides: {
        root: ({ theme: t }) => ({ color: t.vars.palette.text.primary, backgroundColor: t.vars.palette.raised, border: `1px solid ${t.vars.palette.divider}`, overflowWrap: "anywhere" }),
      },
    },
    MuiDrawer: {
      styleOverrides: {
        paper: ({ theme: t }) => ({ backgroundColor: t.vars.palette.AppBar.defaultBg, borderColor: t.vars.palette.divider }),
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          backgroundColor: t.vars.palette.background.paper,
          "& .MuiOutlinedInput-notchedOutline": { borderColor: t.alpha(t.vars.palette.text.primary, 0.52) },
          // MUI resets the border to a fainter one while a tapped field keeps its hover state.
          "@media (hover: none)": {
            "&:hover:not(.Mui-focused, .Mui-error, .Mui-disabled) .MuiOutlinedInput-notchedOutline": {
              borderColor: t.alpha(t.vars.palette.text.primary, 0.52),
            },
          },
        }),
      },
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
