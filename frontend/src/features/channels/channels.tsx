import CampaignOutlinedIcon from "@mui/icons-material/CampaignOutlined";
import ChatOutlinedIcon from "@mui/icons-material/ChatOutlined";
import EmailOutlinedIcon from "@mui/icons-material/EmailOutlined";
import ForumOutlinedIcon from "@mui/icons-material/ForumOutlined";
import LanguageIcon from "@mui/icons-material/Language";
import RecordVoiceOverOutlinedIcon from "@mui/icons-material/RecordVoiceOverOutlined";
import type { ReactNode } from "react";

import type { Channel } from "../../api/gen";

export const channelsPath = "kanaele";

export const channelInfo: Record<Channel, { name: string; example: string; icon: ReactNode }> = {
  email: { name: "E-Mail", example: "Rundmail an Mitglieder oder Eltern", icon: <EmailOutlinedIcon /> },
  whatsapp: { name: "WhatsApp", example: "Gruppen, Communitys oder Kanäle", icon: <ChatOutlinedIcon /> },
  signal: { name: "Signal", example: "Gruppen", icon: <ForumOutlinedIcon /> },
  website: { name: "Website", example: "Neuigkeiten auf eurer Internetseite", icon: <LanguageIcon /> },
  notice_board: { name: "Aushang", example: "Schaukasten oder Schwarzes Brett", icon: <CampaignOutlinedIcon /> },
  in_person: { name: "Persönlich", example: "im Training oder in der Versammlung", icon: <RecordVoiceOverOutlinedIcon /> },
};
