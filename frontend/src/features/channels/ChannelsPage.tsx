import CampaignOutlinedIcon from "@mui/icons-material/CampaignOutlined";
import Card from "@mui/material/Card";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import { PageHeader } from "../../shared/PageHeader";
import { ChannelList } from "./ChannelList";

export function ChannelsPage() {
  return (
    <>
      <PageHeader icon={<CampaignOutlinedIcon />} title="Kanäle" description="Worüber erreicht ihr eure Leute? Schalte ein, was ihr nutzt. Umfragen nennen dann genau diese Kanäle." />
      <Stack spacing={2}>
        <Card>
          <ChannelList />
        </Card>
        <Typography variant="body2" color="textSecondary">
          Änderungen gelten sofort. Mit einem getesteten Postfach verschickt die App Einladungen und Erinnerungen zu Umfragen per E-Mail. Über die anderen Kanäle verteilt ihr selbst, die App liefert Text und Link zum Kopieren.
        </Typography>
      </Stack>
    </>
  );
}
