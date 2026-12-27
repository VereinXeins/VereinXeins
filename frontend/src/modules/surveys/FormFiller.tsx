import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useRef, useState, type FormEvent, type ReactNode } from "react";

import type { SurveyItem, SurveyValue } from "../../api/gen";
import { answersToSend, itemNumber, pages, problemOf, type Values } from "./form";
import { QuestionField } from "./QuestionField";

type Props = {
  items: SurveyItem[];
  // Shown above the questions of the first page.
  intro?: ReactNode;
  // Shown above the button that sends the answers.
  outro?: ReactNode;
  submitLabel: string;
  pending?: boolean;
  onSubmit: (values: SurveyValue[]) => void;
};

export function FormFiller({ items, intro, outro, submitLabel, pending, onSubmit }: Props) {
  const [values, setValues] = useState<Values>({});
  const [index, setIndex] = useState(0);
  const [checked, setChecked] = useState(false);
  const top = useRef<HTMLFormElement>(null);

  const all = pages(items, values);
  const current = Math.min(index, all.length - 1);
  const page = all[current];
  const isLast = current === all.length - 1;
  const answers = answersToSend(items, values);

  const show = (next: number) => {
    setIndex(next);
    setChecked(false);
    top.current?.scrollIntoView();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (page?.questions.some((q) => problemOf(q, values[q.id]))) {
      setChecked(true);
    } else if (isLast) {
      onSubmit(answers);
    } else {
      show(current + 1);
    }
  };

  return (
    <form ref={top} onSubmit={submit}>
      <Stack spacing={3.5} sx={{ alignItems: "stretch" }}>
        {current === 0 && intro}
        {page?.section && (
          <div>
            <Typography variant="h5" component="h2">
              {page.section.title}
            </Typography>
            {page.section.description && (
              <Typography color="textSecondary" sx={{ whiteSpace: "pre-line", mt: 0.5 }}>
                {page.section.description}
              </Typography>
            )}
          </div>
        )}
        {page?.questions.map((q) => (
          <QuestionField
            key={q.id}
            item={q}
            number={itemNumber(items, items.indexOf(q))}
            value={values[q.id]}
            problem={checked ? problemOf(q, values[q.id]) : undefined}
            onChange={(value) => setValues({ ...values, [q.id]: value })}
          />
        ))}
        {isLast && outro}
        <Stack direction="row" sx={{ gap: 1, alignItems: "center", flexWrap: "wrap" }}>
          {current > 0 && (
            <Button size="large" onClick={() => show(current - 1)}>
              Zurück
            </Button>
          )}
          <Button type="submit" variant="contained" size="large" loading={pending} disabled={isLast && answers.length === 0}>
            {isLast ? submitLabel : "Weiter"}
          </Button>
          {all.length > 1 && (
            <Typography variant="body2" color="textSecondary">
              Seite {current + 1} von {all.length}
            </Typography>
          )}
        </Stack>
      </Stack>
    </form>
  );
}
