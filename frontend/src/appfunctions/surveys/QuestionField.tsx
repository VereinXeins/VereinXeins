import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControl from "@mui/material/FormControl";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormGroup from "@mui/material/FormGroup";
import FormHelperText from "@mui/material/FormHelperText";
import FormLabel from "@mui/material/FormLabel";
import IconButton from "@mui/material/IconButton";
import Radio from "@mui/material/Radio";
import RadioGroup from "@mui/material/RadioGroup";
import Rating from "@mui/material/Rating";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import type { SurveyItem, SurveyValue } from "../../api/gen";
import { npsLevels } from "./form";

const optionSx = {
  mx: 0,
  mb: 1,
  px: 1,
  border: 1,
  borderColor: "divider",
  borderRadius: "10px",
  "&:has(:checked)": { borderColor: "secondary.main", bgcolor: "highlight" },
};

type InputProps = { item: SurveyItem; value: SurveyValue; onChange: (value: SurveyValue) => void };
type FieldProps = { item: SurveyItem; number: number; value?: SurveyValue; problem?: string; onChange: (value: SurveyValue) => void };

export function QuestionField({ item, number, value = { questionId: item.id }, problem, onChange }: FieldProps) {
  return (
    <FormControl component="fieldset" fullWidth error={Boolean(problem)} aria-describedby={problem && `${item.id}-problem`}>
      <FormLabel component="legend" sx={{ color: "text.primary", fontWeight: 600, mb: 0.5 }}>
        {number}. {item.title}
        {item.required && " *"}
      </FormLabel>
      {item.description && (
        <Typography variant="body2" color="textSecondary" sx={{ whiteSpace: "pre-line", mb: 1 }}>
          {item.description}
        </Typography>
      )}
      <QuestionInput item={item} value={value} onChange={onChange} />
      {problem && (
        <FormHelperText id={`${item.id}-problem`} role="alert" sx={{ mx: 0 }}>
          {problem}
        </FormHelperText>
      )}
    </FormControl>
  );
}

function QuestionInput(props: InputProps) {
  const { item, value, onChange } = props;
  const questionId = item.id;
  switch (item.type) {
    case "choice":
      return item.multiple ? <MultipleChoice {...props} /> : <SingleChoice {...props} />;
    case "ranking":
      return <RankingInput {...props} />;
    case "likert":
      return <LikertInput {...props} />;
    case "date":
      return (
        <TextField
          type="date"
          size="small"
          value={value.date ?? ""}
          onChange={(e) => onChange({ questionId, date: e.target.value })}
          slotProps={{ htmlInput: { "aria-label": item.title } }}
          sx={{ alignSelf: "flex-start" }}
        />
      );
    case "rating":
      return (
        <Rating
          name={item.id}
          max={item.levels}
          value={value.number ?? null}
          onChange={(_, stars) => onChange({ questionId, number: stars ?? undefined })}
          getLabelText={(stars) => `${stars} von ${item.levels}`}
          size="large"
          sx={{ color: "meter", flexWrap: "wrap", alignSelf: "flex-start" }}
        />
      );
    case "nps":
      return (
        <>
          <RadioGroup row name={item.id} value={value.number ?? ""} onChange={(e) => onChange({ questionId, number: Number(e.target.value) })}>
            {npsLevels.map((n) => (
              <FormControlLabel key={n} value={n} label={n} labelPlacement="top" control={<Radio size="small" />} sx={{ mx: 0 }} />
            ))}
          </RadioGroup>
          <Typography variant="body2" color="textSecondary">
            0 = sehr unwahrscheinlich, 10 = sehr wahrscheinlich
          </Typography>
        </>
      );
    default:
      return item.format === "number" ? (
        <TextField
          type="number"
          size="small"
          value={value.number ?? ""}
          onChange={(e) => onChange({ questionId, number: e.target.value === "" ? undefined : Number(e.target.value) })}
          slotProps={{ htmlInput: { "aria-label": item.title, step: "any", min: -1e9, max: 1e9 } }}
          sx={{ alignSelf: "flex-start" }}
        />
      ) : (
        <TextField
          size="small"
          fullWidth
          multiline={item.format === "long"}
          minRows={item.format === "long" ? 3 : undefined}
          value={value.text ?? ""}
          onChange={(e) => onChange({ questionId, text: e.target.value })}
          slotProps={{ htmlInput: { "aria-label": item.title, maxLength: 4000 } }}
        />
      );
  }
}

function OtherText({ item, value, onChange }: InputProps) {
  return (
    <TextField
      size="small"
      fullWidth
      value={value.other}
      onChange={(e) => onChange({ ...value, other: e.target.value })}
      slotProps={{ htmlInput: { "aria-label": `Sonstiges zu ${item.title}`, maxLength: 500 } }}
    />
  );
}

const otherOption = "other";

function SingleChoice(props: InputProps) {
  const { item, value, onChange } = props;
  const isOther = value.other !== undefined;
  return (
    <>
      <RadioGroup
        name={item.id}
        value={isOther ? otherOption : (value.optionIds?.[0] ?? "")}
        onChange={(e) =>
          onChange(e.target.value === otherOption ? { questionId: item.id, other: "" } : { questionId: item.id, optionIds: [e.target.value] })
        }
      >
        {item.options?.map((o) => <FormControlLabel key={o.id} value={o.id} label={o.label} sx={optionSx} control={<Radio />} />)}
        {item.allowOther && <FormControlLabel value={otherOption} label="Sonstiges" sx={optionSx} control={<Radio />} />}
      </RadioGroup>
      {isOther && <OtherText {...props} />}
    </>
  );
}

function MultipleChoice(props: InputProps) {
  const { item, value, onChange } = props;
  const chosen = value.optionIds ?? [];
  const isOther = value.other !== undefined;
  return (
    <>
      <Typography variant="body2" color="textSecondary">
        Mehrere Antworten möglich
      </Typography>
      <FormGroup>
        {item.options?.map((o) => (
          <FormControlLabel
            key={o.id}
            label={o.label}
            sx={optionSx}
            control={
              <Checkbox
                checked={chosen.includes(o.id)}
                onChange={(e) => onChange({ ...value, optionIds: e.target.checked ? [...chosen, o.id] : chosen.filter((id) => id !== o.id) })}
              />
            }
          />
        ))}
        {item.allowOther && (
          <FormControlLabel
            label="Sonstiges"
            sx={optionSx}
            control={<Checkbox checked={isOther} onChange={(e) => onChange({ ...value, other: e.target.checked ? "" : undefined })} />}
          />
        )}
      </FormGroup>
      {isOther && <OtherText {...props} />}
    </>
  );
}

function RankingInput({ item, value, onChange }: InputProps) {
  const options = item.options ?? [];
  const order = value.optionIds ?? options.map((o) => o.id);
  const choose = (optionIds: string[]) => onChange({ questionId: item.id, optionIds });
  const swap = (i: number) => {
    const [a, b] = order.slice(i, i + 2);
    if (a && b) {
      choose(order.toSpliced(i, 2, b, a));
    }
  };
  return (
    <Stack spacing={1}>
      <Typography variant="body2" color="textSecondary">
        Bringe die Möglichkeiten in deine Reihenfolge, das Wichtigste zuerst.
      </Typography>
      {order.map((id, i) => {
        const label = options.find((o) => o.id === id)?.label;
        return (
          <Stack key={id} direction="row" sx={{ alignItems: "center", pl: 1.5, border: 1, borderColor: "divider", borderRadius: "10px" }}>
            <Typography sx={{ flexGrow: 1 }}>
              {i + 1}. {label}
            </Typography>
            <IconButton aria-label={`${label} nach oben`} disabled={i === 0} onClick={() => swap(i - 1)}>
              <ArrowUpwardIcon />
            </IconButton>
            <IconButton aria-label={`${label} nach unten`} disabled={i === order.length - 1} onClick={() => swap(i)}>
              <ArrowDownwardIcon />
            </IconButton>
          </Stack>
        );
      })}
      {!value.optionIds && (
        <Button size="small" onClick={() => choose(order)} sx={{ alignSelf: "flex-start" }}>
          Reihenfolge so übernehmen
        </Button>
      )}
    </Stack>
  );
}

function LikertInput({ item, value, onChange }: InputProps) {
  const chosen = value.statements ?? [];
  return (
    <Stack spacing={1.5}>
      {item.statements?.map((s) => (
        <div key={s.id}>
          <Typography id={`${s.id}-label`}>{s.label}</Typography>
          <RadioGroup
            row
            name={s.id}
            aria-labelledby={`${s.id}-label`}
            value={chosen.find((c) => c.statementId === s.id)?.optionId ?? ""}
            onChange={(e) =>
              onChange({
                questionId: item.id,
                statements: [...chosen.filter((c) => c.statementId !== s.id), { statementId: s.id, optionId: e.target.value }],
              })
            }
          >
            {item.options?.map((o) => <FormControlLabel key={o.id} value={o.id} label={o.label} control={<Radio size="small" />} />)}
          </RadioGroup>
        </div>
      ))}
    </Stack>
  );
}
