function renderPhoneLink(value) {
  const phone = String(value ?? "").trim();
  if (!phone) return "—";

  const label = phone.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);

  if (!/^\+?[\d\s().-]+$/.test(phone)) return label;
  let dial = phone.replace(/[\s().-]/g, "");
  if (dial.startsWith("00")) dial = `+${dial.slice(2)}`;
  if (!/^\+?\d{7,15}$/.test(dial)) return label;

  return `<a href="tel:${dial}">${label}</a>`;
}

module.exports = renderPhoneLink;
