import EventOutlinedIcon from "@mui/icons-material/EventOutlined";
import FormatListNumberedIcon from "@mui/icons-material/FormatListNumbered";
import NotesIcon from "@mui/icons-material/Notes";
import RadioButtonCheckedIcon from "@mui/icons-material/RadioButtonChecked";
import SpeedOutlinedIcon from "@mui/icons-material/SpeedOutlined";
import StarOutlineIcon from "@mui/icons-material/StarBorder";
import TableChartOutlinedIcon from "@mui/icons-material/TableChartOutlined";
import ViewAgendaOutlinedIcon from "@mui/icons-material/ViewAgendaOutlined";
import type { ReactNode } from "react";

import type { SurveyItemType } from "../../api/gen";

export const itemTypeIcon: Record<SurveyItemType, ReactNode> = {
  choice: <RadioButtonCheckedIcon />,
  text: <NotesIcon />,
  rating: <StarOutlineIcon />,
  date: <EventOutlinedIcon />,
  ranking: <FormatListNumberedIcon />,
  likert: <TableChartOutlinedIcon />,
  nps: <SpeedOutlinedIcon />,
  section: <ViewAgendaOutlinedIcon />,
};
