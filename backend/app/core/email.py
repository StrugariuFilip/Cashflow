import logging
import os
import smtplib
from email.message import EmailMessage

logger = logging.getLogger(__name__)


def send_password_reset_email(recipient: str, reset_url: str) -> None:
    delivery = os.getenv("PASSWORD_RESET_DELIVERY", "console").strip().lower()

    if delivery == "console":
        logger.warning("Development password reset link: %s", reset_url)
        return

    if delivery != "smtp":
        raise RuntimeError("PASSWORD_RESET_DELIVERY must be 'console' or 'smtp'")

    host = os.getenv("SMTP_HOST")
    sender = os.getenv("SMTP_FROM")
    if not host or not sender:
        raise RuntimeError("SMTP_HOST and SMTP_FROM are required for SMTP delivery")

    port = int(os.getenv("SMTP_PORT", "587"))
    username = os.getenv("SMTP_USERNAME")
    password = os.getenv("SMTP_PASSWORD")
    message = EmailMessage()
    message["Subject"] = "Reset your CashFlow password"
    message["From"] = sender
    message["To"] = recipient
    message.set_content(
        "We received a request to reset your CashFlow password.\n\n"
        f"Use this one-time link within 30 minutes:\n{reset_url}\n\n"
        "If you did not request this, you can ignore this email."
    )

    with smtplib.SMTP(host, port, timeout=15) as smtp:
        smtp.ehlo()
        smtp.starttls()
        smtp.ehlo()
        if username:
            smtp.login(username, password or "")
        smtp.send_message(message)
