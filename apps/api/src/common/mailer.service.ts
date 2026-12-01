import { Global, Injectable, Logger, Module } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { config } from '../config';

/** Sends email via SMTP when configured; otherwise logs the message (local development). */
@Injectable()
export class MailerService {
  private readonly log = new Logger('Mailer');
  private transport = config.smtp
    ? nodemailer.createTransport({ host: config.smtp.host, port: config.smtp.port, auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined })
    : null;

  get enabled() {
    return !!this.transport;
  }

  async send(to: string, subject: string, text: string) {
    if (!this.transport) {
      this.log.log(`\n──── EMAIL (dev, not sent) ────\nTo: ${to}\nSubject: ${subject}\n\n${text}\n──────────────────────────────`);
      return;
    }
    await this.transport.sendMail({ from: config.smtp!.from, to, subject, text });
  }
}

@Global()
@Module({ providers: [MailerService], exports: [MailerService] })
export class MailerModule {}
