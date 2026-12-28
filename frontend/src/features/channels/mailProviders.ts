import type { MailPort } from "../../api/gen";

export interface MailProvider {
  name: string;
  host: string;
  port: MailPort;
  hint?: string;
}

export const microsoft365 = "Microsoft 365";

export const mailProviders: MailProvider[] = [
  {
    name: microsoft365,
    host: "smtp.office365.com",
    port: 587,
    hint: "Bei Microsoft 365 muss für dieses Postfach „Authentifiziertes SMTP“ eingeschaltet sein. Das macht, wer bei euch Microsoft 365 verwaltet.",
  },
  { name: "IONOS", host: "smtp.ionos.de", port: 465 },
  { name: "Strato", host: "smtp.strato.de", port: 465 },
  {
    name: "Google",
    host: "smtp.gmail.com",
    port: 465,
    hint: "Google verlangt hier ein eigenes App-Passwort. Du erzeugst es in den Sicherheitseinstellungen des Google-Kontos.",
  },
  { name: "GMX", host: "mail.gmx.net", port: 465, hint: "Bei GMX muss in den Einstellungen des Postfachs der Zugriff über POP3 und IMAP eingeschaltet sein." },
];

export const otherProvider = "Anderer Anbieter";

export const providerOf = (host?: string, port?: MailPort) => mailProviders.find((p) => p.host === host && p.port === port);
