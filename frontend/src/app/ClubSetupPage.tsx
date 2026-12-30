import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import CheckIcon from "@mui/icons-material/Check";
import ChecklistOutlinedIcon from "@mui/icons-material/ChecklistOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Card from "@mui/material/Card";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { Navigate, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";

import { useMe, useTenant } from "../features/auth/session";
import { setupPath } from "../features/setup/access";
import { AreasStep } from "../features/setup/AreasStep";
import { ChannelsStep } from "../features/setup/ChannelsStep";
import { DoneStep } from "../features/setup/DoneStep";
import { rememberSetupSeen } from "../features/setup/firstVisit";
import { MembersStep } from "../features/setup/MembersStep";
import { PeopleStep } from "../features/setup/PeopleStep";
import { PermissionsStep } from "../features/setup/PermissionsStep";
import { stepSlugs, type StepKey } from "../features/setup/stepSearch";
import { StepStateIcon } from "../features/setup/StepStateIcon";
import { useSaveSetup } from "../features/setup/useSaveSetup";
import { stepStateLabel, useSetupSteps } from "../features/setup/useSetupSteps";
import { ErrorAlert } from "../shared/ErrorAlert";
import { PageHeader } from "../shared/PageHeader";
import { dashboardPage, tenantCategories } from "./tenantPages";

export function ClubSetupPage() {
  const me = useMe();
  const tenant = useTenant();
  const navigate = useNavigate();
  const { schritt } = useSearch({ from: "/authed/vereine/$tenantId/einrichtung" });
  const { steps, isPending, isLoaded, error } = useSetupSteps();
  const { save, reset, ...saving } = useSaveSetup();

  useEffect(() => rememberSetupSeen(me, tenant), [me, tenant]);

  const page = `/vereine/${tenant.id}/${setupPath}`;
  const finished = tenant.setup?.finished ?? false;
  const all = [
    ...steps,
    { key: "done" as const, title: "Fertig", text: finished ? "Einrichtung abgeschlossen" : "Einrichtung abschließen", state: finished ? ("done" as const) : ("open" as const) },
  ];

  if (isLoaded && !schritt) {
    const next = all.find((s) => s.state === "open") ?? all[all.length - 1];
    return <Navigate to={page} search={{ schritt: stepSlugs[next?.key ?? "done"] }} replace />;
  }

  const index = Math.max(0, all.findIndex((s) => stepSlugs[s.key] === schritt));
  const current = all[index];
  const go = (key: StepKey | undefined) => {
    reset();
    if (key) {
      void navigate({ to: page, search: { schritt: stepSlugs[key] } });
    }
  };
  const goNext = () => go(all[index + 1]?.key);
  const toOverview = () => void navigate({ to: `/vereine/${tenant.id}/${dashboardPage.path}` });
  const open = current?.state === "open";

  const content = (key: StepKey) => {
    switch (key) {
      case "areas":
        return <AreasStep open={open} />;
      case "people":
        return <PeopleStep open={open} onAreas={() => go("areas")} />;
      case "members":
        return <MembersStep open={open} />;
      case "channels":
        return <ChannelsStep />;
      case "permissions":
        return <PermissionsStep />;
      case "done":
        return <DoneStep steps={steps} nextPages={tenantCategories(tenant).flatMap((c) => c.pages)} onStep={go} />;
    }
  };

  const forward = (key: StepKey) => {
    if (key === "done") {
      return finished ? (
        <Button variant="contained" size="large" endIcon={<ArrowForwardIcon />} onClick={toOverview}>
          Zur Übersicht
        </Button>
      ) : (
        <Button variant="contained" size="large" startIcon={<CheckIcon />} loading={saving.isPending} onClick={() => save({ finished: true }, toOverview)}>
          Einrichtung abschließen
        </Button>
      );
    }
    return open ? (
      <Button variant="outlined" size="large" loading={saving.isPending} onClick={() => save({ skippedSteps: [...(tenant.setup?.skippedSteps ?? []), key] }, goNext)}>
        {key === "permissions" ? "Standard übernehmen" : "Vorerst überspringen"}
      </Button>
    ) : (
      <Button variant="contained" size="large" endIcon={<ArrowForwardIcon />} onClick={goNext}>
        Weiter
      </Button>
    );
  };

  return (
    <>
      <PageHeader icon={<ChecklistOutlinedIcon />} title="Ersteinrichtung" description="Schritt für Schritt zum startklaren Verein. Du kannst jederzeit unterbrechen und später alles wieder ändern." />
      <Stack spacing={3}>
        <ErrorAlert error={error} />
        {isPending && !error && <CircularProgress />}
        {isLoaded && current && (
          <Box sx={{ display: "grid", gap: 3, alignItems: "start", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "300px minmax(0, 1fr)" } }}>
            <Card component="nav" aria-label="Schritte der Ersteinrichtung" sx={{ p: 1.5, display: { xs: "none", lg: "block" } }}>
              <Stack component="ol" spacing={0.5} sx={{ listStyle: "none", p: 0, m: 0 }}>
                {all.map((s, i) => (
                  <li key={s.key}>
                    <ButtonBase
                      onClick={() => go(s.key)}
                      aria-current={i === index ? "step" : undefined}
                      sx={{
                        width: "100%",
                        minHeight: 64,
                        gap: 1.5,
                        px: 2,
                        py: 1.25,
                        justifyContent: "flex-start",
                        textAlign: "left",
                        borderRadius: "12px",
                        bgcolor: i === index ? "highlight" : "transparent",
                        "&:hover": { bgcolor: i === index ? "highlight" : "action.hover" },
                        "&.Mui-focusVisible": { outline: 2, outlineColor: "text.primary" },
                      }}
                    >
                      <StepStateIcon state={s.state} />
                      <span>
                        <Typography component="span" sx={{ display: "block", fontWeight: 600 }}>
                          {i + 1}. {s.title}
                        </Typography>
                        <Typography component="span" variant="body2" color="textSecondary">
                          {s.state === "skipped" ? stepStateLabel.skipped : s.text}
                        </Typography>
                      </span>
                    </ButtonBase>
                  </li>
                ))}
              </Stack>
            </Card>

            <StepCard key={current.key} overline={`Schritt ${index + 1} von ${all.length}`} title={current.title}>
              <Stack direction="row" spacing={1} role="status" sx={{ alignItems: "center", mb: 3 }}>
                <StepStateIcon state={current.state} />
                <Typography>
                  {stepStateLabel[current.state]}: {current.text}
                </Typography>
              </Stack>
              {content(current.key)}
              <Stack spacing={2} sx={{ mt: 4, pt: 3, borderTop: 1, borderColor: "divider" }}>
                <ErrorAlert error={saving.error} />
                <Stack direction={{ xs: "column-reverse", sm: "row" }} spacing={2} sx={{ justifyContent: "space-between" }}>
                  {index > 0 ? (
                    <Button size="large" startIcon={<ArrowBackIcon />} onClick={() => go(all[index - 1]?.key)}>
                      Zurück
                    </Button>
                  ) : (
                    <span />
                  )}
                  {forward(current.key)}
                </Stack>
              </Stack>
            </StepCard>
          </Box>
        )}
      </Stack>
    </>
  );
}

function StepCard({ overline, title, children }: { overline: string; title: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  // The buttons are at the end of a step, the next one has to be read from its start.
  useEffect(() => heading.current?.focus(), []);
  return (
    <Card component="section" sx={{ p: { xs: 2.5, sm: 4 } }}>
      <Typography color="textSecondary">{overline}</Typography>
      <Typography ref={heading} tabIndex={-1} variant="h5" component="h2" sx={{ mb: 1, outline: "none", scrollMarginTop: 96 }}>
        {title}
      </Typography>
      {children}
    </Card>
  );
}
