-- Empty if the survey started without mails. Then nobody has agreed to automatic reminders.
ALTER TABLE surveys.surveys ADD COLUMN automatic_reminders boolean;
