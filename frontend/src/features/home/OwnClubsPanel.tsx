import List from "@mui/material/List";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";

import type { OwnOffice } from "../../api/gen";
import { getOverviewOptions } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { LinkRow } from "../../shared/LinkRow";
import { Panel } from "../../shared/Panel";
import { TenantIcon } from "../../shared/TenantIcon";
import { useMe } from "../auth/session";

const officeText = ({ name, areaName, deputy }: OwnOffice) => `${deputy ? "Du vertrittst das Amt" : "Dein Amt"}: ${name} (${areaName})`;

export function OwnClubsPanel() {
  const { tenants } = useMe();
  const overview = useQuery(getOverviewOptions());
  const officesOf = (tenantId: string) => overview.data?.find(({ tenant }) => tenant.id === tenantId)?.offices ?? [];

  const title = tenants.length !== 1 ? "Deine Vereine" : tenants[0]?.kind === "district" ? "Dein Bezirk" : "Dein Verein";

  return (
    <Panel title={title}>
      <ErrorAlert error={overview.error} />
      {tenants.length === 0 && <Typography>Du gehörst hier noch zu keinem Verein. Bitte frage im Vorstand deines Vereins nach.</Typography>}
      <List disablePadding sx={{ mx: -1.5 }}>
        {tenants.map((tenant) => (
          <LinkRow key={tenant.id} to={`/vereine/${tenant.id}/uebersicht`} icon={<TenantIcon kind={tenant.kind} size={48} />} title={tenant.name}>
            {officesOf(tenant.id).map((office) => (
              <Typography key={office.id} color="textSecondary">
                {officeText(office)}
              </Typography>
            ))}
          </LinkRow>
        ))}
      </List>
    </Panel>
  );
}
