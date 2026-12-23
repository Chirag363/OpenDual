// What a control on a web page is and says, by what a person sees on it, and whether pressing it commits the owner to something.

/**
 * Labels that commit the owner to something. Only the start counts, so "Order history" and "Delivery times" are links like any other.
 * ponytail: a word list. A button that says none of these is left to the model's own instructions; a page-reading check could replace it.
 */
const COMMITS = /^(?:(?:yes|ok|i),? |[a-z]+(?: in)? (?:and|&|to) )?(?:buy|pay|purchase|place (?:your |my |the )?(?:order|bid)|order now|order and pay|complete|check ?out now|confirm|submit|send|post|publish|share|tweet|reply|comment|invite|rsvp|merge|delete|remove|cancel (?:my |your |the )?(?:order|subscription|plan|account|booking|membership)|unsubscribe|subscribe|start (?:my |your )?(?:free )?trial|upgrade|transfer|withdraw|donate|book|reserve|apply now|accept|agree|allow|authori[sz]e|grant|approve|sign (?:up|and|document)|create (?:an |my |your )?account|register|deactivate|close (?:my |your )?account)\b/i;

/** The same in other common languages, by stem, since word ends vary. */
const COMMITS_ELSEWHERE = /^(?:jetzt |zahlungspflichtig )?(?:kauf|bestell|bezahl|sende|absenden|l[öo]sch|akzeptier|zustimm|best[äa]tig|buch)|^(?:compr|envi|public|elimin|acept|aceit|confirm|reserv|finaliz|exclu)(?:ar|a|e|ir|i)\b|^pag(?:ar|a|ue|are)\b|^(?:achet|command|pay|envoy|publi|supprim|accept|confirm|r[ée]serv)(?:e|é)|^(?:acquist|ordin|invi|pubblic|accett|conferm|prenot)[aoi]|खरीद|भुगतान|भेज|हटा|स्वीकार|购买|購買|付款|支付|提交|发送|發送|删除|刪除|同意|购入|購入|注文|送信|削除|구매|결제|보내기|삭제|동의|купить|оплатить|заказать|отправить|удалить|принять|شراء|دفع|إرسال|حذف|موافق/i;

/** Fields only the owner fills in: passwords, one-time codes and card numbers. A PIN code is a postal code in India. */
export const SECRET = "passw|passcode|passphrase|one.?time|\\b(?:otp|totp|2fa|mfa|cvv|cvc|csc|cvn)\\b|cc-(?:number|csc|exp)|card.?(?:number|no\\b)|(?:security|verification|authenticat\\w*|confirmation|sms|login|access).?code|\\bpin\\b(?!.?code)"
  // The same in other languages, for a password that the owner made visible, and the keys sites hand out.
  + "|\\bpwd\\b|contrase|\\bsenha\\b|mot.?de.?passe|kennwort|wachtwoord|\\bhas[łl]o\\b|парол|密码|密碼|パスワード|비밀번호|पासवर्ड|كلمة (?:ال)?(?:مرور|سر)|api.?key|(?:secret|private).?key|access.?token|(?:recovery|seed|secret).?phrase";
/** Whether what a control says commits the owner, ignoring symbols and prices before the words. */
export const says = (text: string): boolean => {
  const words = text.replace(/^[^\p{L}]+/u, "");
  return COMMITS.test(words) || COMMITS_ELSEWHERE.test(words);
};

export interface Control { label: string; shown?: string; inner?: string[]; frame?: boolean; foreign: boolean; submits: boolean; search: boolean; writes: boolean; secret: boolean; form?: { label: string; posts: boolean } }

/** Runs in the page: what the control is, by what a person sees on it. */
export function inspect(element: Element, secret: string): Control {
  const found = element.closest("button, a, input, select, textarea, summary, label, [role=button], [role=link], [role=menuitem], [role=checkbox], [contenteditable]") ?? element;
  // Pressing a label presses its control, wherever on the page that is.
  const control = (found as HTMLLabelElement).control ?? found;
  const read = (item: Element) => {
    const field = item as HTMLInputElement;
    const own = item.tagName === "INPUT" && /^(?:submit|button|reset|image)$/.test(field.type) ? field.value || field.alt : "";
    const labels = [...(field.labels ?? [])].map((label) => {
      const words = label.cloneNode(true) as Element; // a label around a list would name it by its options
      words.querySelectorAll("select, textarea, [contenteditable]").forEach((inside) => inside.remove());
      return words.textContent;
    }).join(" ");
    const named = (item.getAttribute("aria-labelledby") ?? "").split(/\s+/).map((id) => id && item.ownerDocument.getElementById(id)?.textContent).join(" ").trim();
    // What a field holds is not its name.
    const holds = /^(?:SELECT|TEXTAREA)$/.test(item.tagName) || /^(?:|true|plaintext-only)$/.test(item.getAttribute("contenteditable") ?? "no");
    return (named || item.getAttribute("aria-label") || own || (holds ? "" : (item as HTMLElement).innerText) || labels || item.getAttribute("title") || item.querySelector("img[alt]")?.getAttribute("alt") || "").replace(/\s+/g, " ").trim().slice(0, 200);
  };
  const input = control as HTMLInputElement;
  const form = input.form ?? control.closest("form");
  const submit = form && [...form.querySelectorAll("button, input[type=submit], input[type=image]")].find((item) => item.tagName === "INPUT" || (item as HTMLButtonElement).type === "submit");
  const label = read(control);
  const hints = `${input.name ?? ""} ${control.id} ${control.getAttribute("autocomplete") ?? ""} ${label} ${control.getAttribute("placeholder") ?? ""}`;
  const inside = (item: Element) => [...item.querySelectorAll("button, a, input, label, [role=button], [role=link], [role=menuitem]")].slice(0, 200).map(read);
  const language = document.documentElement.lang.toLowerCase();
  const writes = control.tagName === "TEXTAREA" || (control as HTMLElement).isContentEditable;
  const wording = `${label} ${control.getAttribute("placeholder") ?? ""}`;
  return {
    // What the page tells a screen reader can differ from what a person sees, and a click on a box lands on what is inside it.
    label, shown: ((control as HTMLElement).innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 200),
    inner: [...(control === found ? [] : [read(found)]), ...(element.matches("a, button, input, select, textarea") ? [] : inside(element))],
    frame: /^(?:IFRAME|FRAME|OBJECT|EMBED)$/.test(element.tagName),
    foreign: Boolean(language && !language.startsWith("en")) || /[^\p{Script=Latin}\p{N}\p{P}\p{S}\p{Z}\s]/u.test(label) || !label,
    submits: (control.tagName === "BUTTON" && input.type === "submit" && Boolean(form)) || (control.tagName === "INPUT" && /^(?:submit|image)$/.test(input.type)),
    search: input.type === "search" || control.getAttribute("role") === "searchbox" || form?.getAttribute("role") === "search" || /^(?:q|query|search|s)$/i.test(input.name ?? "") 
      // "Search or type a message" is a message box too, so there the words alone do not count.
      || (!writes && /\bsearch\b/i.test(wording) && !/\b(?:message|reply|comment|post)\b/i.test(wording)),
    writes,
    secret: input.type === "password" || (control.tagName === "INPUT" && input.maxLength === 1) || /^(?:code|token)$/i.test(input.name ?? "") || new RegExp(secret, "i").test(hints),
    ...(form && { form: { label: submit ? read(submit) : "", posts: form.method === "post" } }),
  };
}

/** Whether pressing this commits the owner. In a language the list does not cover, or without a label, any form that sends data does. */
export function commits({ label, shown = "", inner = [], foreign, submits, search, form }: Control): boolean {
  if ([label, shown, ...inner].some(says)) return true;
  if (search) return false;
  return (foreign && submits && form?.posts === true);
}

/** Whether Enter in this field commits: it sends a message box, or its form would. */
export function entersCommit(control: Control): boolean {
  if (control.search) return false;
  // A chat box often has no form or button to go by, so anything not known to be harmless counts.
  return control.writes || !/^(?:next|continue|log ?in|sign ?in|go|find|filter|search)\b/i.test(control.form?.label ?? "");
}
