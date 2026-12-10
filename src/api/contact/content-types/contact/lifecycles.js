function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function phoneHtml(phone) {
  const display = escapeHtml(phone);
  const number = String(phone ?? "").trim().replace(/[\s().-]/g, "");
  return /^\+?\d{9,15}$/.test(number)
    ? '<a href="tel:' + number + '">' + display + '</a>'
    : display;
}

function farmSheetLink() {
  // The actual customer worksheet URL is configured on the server, not in this repository.
  const value = process.env.FARM_LEADS_SHEET_URL;
  if (!value) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "docs.google.com" ||
        !/^\/spreadsheets\/d\/[A-Za-z0-9_-]+\/edit$/.test(url.pathname) ||
        !/^\d+$/.test(url.searchParams.get("gid") || "")) return "";
    return '<p><a href="' + escapeHtml(url.href) + '">Deschide tabelul de leaduri</a></p>';
  } catch {
    return "";
  }
}

module.exports = {
  async afterCreate(event) {
    const { result } = event;
    const FirstName = result.FirstName;
    const LastName = result.LastName;
    const Phone = result.Phone;
    const email = result.Email;
    const Message = result.Message;
    // Preview submissions are explicitly marked by the server, never by the form UI.
    const isFarmPreviewTest = typeof Message === "string" && Message.startsWith("[ANFEED FARM PREVIEW TEST]\\n");

    const isFarmContact = isFarmPreviewTest || (typeof Message === "string" && (
      (Message.startsWith("Specie: ") && Message.includes("\nCategorie: ") &&
        Message.includes("\nCantitate: ") && Message.includes("\nJudeț: ")) ||
      (Message.startsWith("Állatfaj / Specie: ") && Message.includes("\nMennyiség / Cantitate: ") &&
        Message.includes("\nMegye / Județ: "))
    ));

    setTimeout(async () => {
      if (email && !isFarmPreviewTest) {
        try {
          await strapi.plugins["email-designer"].services.email.sendTemplatedEmail(
            {
              to: email,
              from: "noreply@anfeed.ro",
            },
            {
              templateReferenceId: 2,
              subject: `Anfeed Contact`,
            }
          );
        } catch (err) {
          console.error("Hiba az auto-reply emailnel:", err);
        }
      }

      try {
        /** "manm@anfeed.ro", "laszloi@anfeed.ro" */
        await strapi.plugins["email"].services.email.send({
          to: isFarmPreviewTest
            ? ["bedoa@anfeed.ro"]
            : ["comenzi@anfeed.ro", "bedoa@anfeed.ro", "laszloi@anfeed.ro", "manm@anfeed.ro"],
          from: "noreply@anfeed.ro",
          subject: isFarmPreviewTest ? "[TEST] Contact fermier" : isFarmContact ? "Contact fermier" : "Contact",
          html: `
          ${isFarmContact
            ? `Name: ${escapeHtml([LastName, FirstName].filter(Boolean).join(" ").trim())}<br>`
            : `FirstName: ${escapeHtml(FirstName)}<br>\n          LastName: ${escapeHtml(LastName)}<br>`}
          Phone: ${phoneHtml(Phone)}<br>
          Email: ${escapeHtml(email || "—")}<br>
          Message: ${escapeHtml(Message).replace(/\r?\n/g, "<br>")}<br>
          ${isFarmContact && !isFarmPreviewTest ? farmSheetLink() : ""}
          `,
        });
      } catch (err) {
        console.error("Hiba az admin notification emailnel:", err);
      }
    }, 0);
  },
};
