const names: Record<string, string> = { clickup: "ClickUp", github: "GitHub", hubspot: "HubSpot", gitlab: "GitLab", youtube: "YouTube", linkedin: "LinkedIn" };
// ponytail: connections come back as slugs only, so "googlecalendar" reads as "Google Calendar" by rule, not by lookup.
export const appName = (slug: string) => names[slug] ?? slug.replace(/^google(?=[a-z])/, "google ").replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
