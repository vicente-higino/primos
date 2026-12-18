import { createTheme } from "@mui/material/styles"
import { outlinedInputClasses } from "@mui/material/OutlinedInput"

// Shared tokens. Tailwind reads the same values through MUI's CSS variables (see index.css).
const ink = "#222722"
const muted = "#555e55"
const rule = "#d5dad3"
const field = "#939c93"
const focus = "#1476d1"
const focusRing = { outline: `3px solid ${focus}`, outlineOffset: 2 }

export const theme = createTheme({
  cssVariables: true,
  palette: {
    primary: { main: "#bb351d", dark: "#922811", contrastText: "#ffffff" },
    success: { main: "#196244" },
    error: { main: "#a32913" },
    info: { main: "#135d84" },
    warning: { main: "#8a4407" },
    text: { primary: ink, secondary: muted, disabled: "#596059" },
    divider: rule,
    background: { default: "#f7f8f6", paper: "#ffffff" },
    action: { hover: "#ecefe9", disabledBackground: "#e5e8e3", disabled: "#596059" },
  },
  shape: { borderRadius: 6 },
  typography: {
    fontFamily: 'Inter, "Segoe UI", Arial, sans-serif',
    h1: { fontSize: "clamp(1.5rem, 3vw, 2rem)", fontWeight: 700, letterSpacing: "-.035em", lineHeight: 1.2 },
    h2: { fontSize: "1.5rem", fontWeight: 700, letterSpacing: "-.025em", lineHeight: 1.25 },
    button: { textTransform: "none", fontWeight: 600, fontSize: "1rem", letterSpacing: 0 },
  },
  components: {
    MuiButtonBase: {
      styleOverrides: {
        root: {
          touchAction: "manipulation",
          scrollMarginBlock: 12,
          "&.Mui-focusVisible": focusRing,
        },
      },
    },
    // Touch first: every button is at least 48 × 48 CSS pixels.
    MuiButton: {
      defaultProps: { variant: "outlined", color: "inherit", disableElevation: true },
      styleOverrides: { root: { minHeight: 48, minWidth: 48, paddingInline: 14, lineHeight: 1.3 } },
      variants: [
        {
          props: { variant: "outlined", color: "inherit" },
          style: { borderColor: rule, backgroundColor: "#ffffff", "&:hover": { backgroundColor: "#ecefe9" } },
        },
      ],
    },
    MuiIconButton: { styleOverrides: { root: { minHeight: 48, minWidth: 48 } } },
    // Legacy area CSS still sizes bare inputs; the MUI layer wins wherever it sets a value.
    MuiInputBase: { styleOverrides: { input: { minHeight: 0, minWidth: 0 } } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          backgroundColor: "#ffffff",
          scrollMarginBlock: 12,
          [`& .${outlinedInputClasses.notchedOutline}`]: { borderColor: field },
          [`&.${outlinedInputClasses.focused} .${outlinedInputClasses.notchedOutline}`]: { borderColor: focus, borderWidth: 3 },
        },
        // 23px line + 25px padding = 48px field height.
        input: { paddingBlock: 12.5, paddingInline: 14 },
      },
    },
    MuiNativeSelect: { styleOverrides: { select: { paddingBlock: 12.5 } } },
    MuiAlert: { styleOverrides: { root: { alignItems: "center" } } },
  },
})
