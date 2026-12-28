import CheckBoxIcon from "@mui/icons-material/CheckBox";
import CheckBoxOutlineBlankIcon from "@mui/icons-material/CheckBoxOutlineBlank";
import RadioButtonCheckedIcon from "@mui/icons-material/RadioButtonChecked";
import RadioButtonUncheckedIcon from "@mui/icons-material/RadioButtonUnchecked";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Rating from "@mui/material/Rating";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { ReactNode } from "react";

import type { SurveyItem, SurveyValue } from "../../api/gen";
import { formatDate } from "../../shared/format";
import { formatExact, isAnswered, npsLevels } from "./form";

type Props = { item: SurveyItem; value: SurveyValue };

export function AnswerValue({ item, value }: { item: SurveyItem; value?: SurveyValue }) {
  if (!isAnswered(value)) {
    return <Typography color="textSecondary">Keine Antwort</Typography>;
  }
  switch (item.type) {
    case "choice":
      return <ChosenOptions item={item} value={value} />;
    case "ranking":
      return <Ranking item={item} value={value} />;
    case "likert":
      return <RatedStatements item={item} value={value} />;
    case "rating":
      return (
        <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap", columnGap: 1.5 }}>
          <Rating readOnly aria-hidden max={item.levels} value={value.number ?? null} sx={{ color: "meter" }} />
          <Typography sx={{ fontWeight: 600 }}>
            {value.number} von {item.levels}
          </Typography>
        </Stack>
      );
    case "nps":
      return <Recommendation value={value} />;
    case "date":
      return <Quote>{value.date && formatDate(value.date)}</Quote>;
    default:
      return <Quote>{value.number === undefined ? value.text : formatExact(value.number)}</Quote>;
  }
}

function Quote({ children }: { children: ReactNode }) {
  return (
    <Typography sx={{ whiteSpace: "pre-line", overflowWrap: "anywhere", px: 2, py: 1.25, borderLeft: 3, borderColor: "secondary.main", borderRadius: "4px", bgcolor: "action.hover" }}>
      {children}
    </Typography>
  );
}

const plainList = { listStyle: "none", p: 0, m: 0 };

function ChosenOptions({ item, value }: Props) {
  const [Chosen, Other] = item.multiple ? [CheckBoxIcon, CheckBoxOutlineBlankIcon] : [RadioButtonCheckedIcon, RadioButtonUncheckedIcon];
  const options = (item.options ?? []).map((o) => ({ ...o, chosen: Boolean(value.optionIds?.includes(o.id)) }));
  if (item.allowOther || value.other) {
    options.push({ id: "other", label: value.other ? `Sonstiges: ${value.other}` : "Sonstiges", chosen: Boolean(value.other) });
  }
  return (
    <Stack component="ul" spacing={1} sx={plainList}>
      {options.map(({ id, label, chosen }) => (
        <Stack
          key={id}
          component="li"
          direction="row"
          spacing={1.25}
          sx={{
            alignItems: "center",
            px: 1.5,
            py: 1,
            border: 1,
            borderRadius: "10px",
            borderColor: chosen ? "secondary.main" : "divider",
            bgcolor: chosen ? "highlight" : undefined,
            color: chosen ? "text.primary" : "text.secondary",
          }}
        >
          {chosen ? <Chosen fontSize="small" titleAccess="Gewählt" sx={{ color: "meter" }} /> : <Other fontSize="small" />}
          <Typography sx={{ fontWeight: chosen ? 600 : undefined, overflowWrap: "anywhere", minWidth: 0 }}>{label}</Typography>
        </Stack>
      ))}
    </Stack>
  );
}

function Ranking({ item, value }: Props) {
  return (
    <Stack component="ol" spacing={1} sx={plainList}>
      {value.optionIds?.map((id, i) => (
        <Stack key={id} component="li" direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
          <Box
            sx={{
              width: 30,
              height: 30,
              flexShrink: 0,
              display: "grid",
              placeItems: "center",
              borderRadius: "50%",
              fontWeight: 700,
              ...(i === 0 ? { bgcolor: "secondary.main", color: "secondary.contrastText" } : { bgcolor: "highlight" }),
            }}
          >
            {i + 1}
          </Box>
          <Typography sx={{ overflowWrap: "anywhere", minWidth: 0 }}>{item.options?.find((o) => o.id === id)?.label}</Typography>
        </Stack>
      ))}
    </Stack>
  );
}

function RatedStatements({ item, value }: Props) {
  return (
    <Stack component="ul" sx={{ ...plainList, "& > li + li": { borderTop: 1, borderColor: "divider" } }}>
      {item.statements?.map((s) => {
        const chosen = value.statements?.find((v) => v.statementId === s.id)?.optionId;
        const label = item.options?.find((o) => o.id === chosen)?.label;
        return (
          <Stack key={s.id} component="li" direction="row" sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1, py: 1 }}>
            <Typography sx={{ overflowWrap: "anywhere", minWidth: 0 }}>{s.label}</Typography>
            {label === undefined ? (
              <Typography variant="body2" color="textSecondary">
                Keine Antwort
              </Typography>
            ) : (
              <Chip variant="outlined" color="secondary" label={label} sx={{ height: "auto", minHeight: 32, "& .MuiChip-label": { whiteSpace: "normal", py: 0.5 } }} />
            )}
          </Stack>
        );
      })}
    </Stack>
  );
}

function Recommendation({ value }: { value: SurveyValue }) {
  return (
    <>
      <Typography sx={{ fontWeight: 600, mb: 1 }}>{value.number} von 10</Typography>
      <Stack direction="row" aria-hidden sx={{ flexWrap: "wrap", gap: 0.5 }}>
        {npsLevels.map((n) => (
          <Box
            key={n}
            sx={{
              width: 34,
              height: 34,
              display: "grid",
              placeItems: "center",
              border: 1,
              borderRadius: "8px",
              ...(n === value.number
                ? { borderColor: "secondary.main", bgcolor: "secondary.main", color: "secondary.contrastText", fontWeight: 700 }
                : { borderColor: "divider", color: "text.secondary" }),
            }}
          >
            {n}
          </Box>
        ))}
      </Stack>
      <Typography variant="body2" color="textSecondary" sx={{ mt: 0.75 }}>
        0 = sehr unwahrscheinlich, 10 = sehr wahrscheinlich
      </Typography>
    </>
  );
}
