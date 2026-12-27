import Box from "@mui/material/Box";

import smallOnDark from "../assets/brand/logo-klein-dunkel.svg";
import smallOnLight from "../assets/brand/logo-klein-hell.svg";
import largeOnDark from "../assets/brand/logo-quer-dunkel.svg";
import largeOnLight from "../assets/brand/logo-quer-hell.svg";

const logos = {
  small: { onLight: smallOnLight, onDark: smallOnDark, height: 30 },
  large: { onLight: largeOnLight, onDark: largeOnDark, height: 48 },
};

export function BrandMark({ size = "small" }: { size?: keyof typeof logos }) {
  const { onLight, onDark, height } = logos[size];
  return (
    <>
      <Box component="img" src={onLight} alt="VereinXeins" sx={[{ height, display: "block" }, (t) => t.applyStyles("dark", { display: "none" })]} />
      <Box component="img" src={onDark} alt="VereinXeins" sx={[{ height, display: "none" }, (t) => t.applyStyles("dark", { display: "block" })]} />
    </>
  );
}
