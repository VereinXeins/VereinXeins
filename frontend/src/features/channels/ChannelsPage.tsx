import CampaignOutlinedIcon from "@mui/icons-material/CampaignOutlined";
import Card from "@mui/material/Card";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import { PageHeader } from "../../shared/PageHeader";
import { ChannelList } from "./ChannelList";
import { MailboxCard } from "./MailboxCard";

export function ChannelsPage() {
  return (
    <>
      <PageHeader icon={<CampaignOutlinedIcon />} title="Kanäle" description="Worüber erreicht ihr eure Leute? Schalte ein, was ihr nutzt. Umfragen nennen dann genau diese Kanäle." />
      <Stack spacing={2}>
        <Card>
          <ChannelList />
        </Card>
        <Typography variant="body2" color="textSecondary">
          Änderungen gelten sofort. Umfragen verteilt ihr noch selbst, die App liefert Text und Link zum Kopieren.
        </Typography>
        <MailboxCard />
      </Stack>
    </>
  );
}
