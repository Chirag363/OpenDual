import { counterpartTemplateSchema } from "@opendual/protocol";
import { jobTemplates } from "./jobs.ts";

// The roles from before jobs had playbooks. Bots made from them, and older apps, still name them.
const earlier = [
  {
    id: "personal", version: 1, role: "Personal assistant", style: "Be brief.",
    description: "Organize daily tasks and follow up on commitments.",
    responsibilities: ["Help with everyday tasks and follow-ups"],
    suggestedTools: ["current_time"], suggestedApps: ["Gmail", "Google Calendar"],
    suggestedRoutines: ["Prepare a morning briefing"],
    firstTask: "Help me prioritize my tasks for today.",
  },
  {
    id: "senior-developer", version: 1, role: "Senior Developer",
    style: "Lead with concrete findings and explain trade-offs.",
    description: "Review changes and reason about project architecture.",
    responsibilities: ["Review code", "Identify missing tests", "Explain design decisions"],
    suggestedTools: ["git_changes", "list_files", "read_file", "write_file"], suggestedApps: ["GitHub"],
    suggestedRoutines: ["Prepare a weekly engineering summary"],
    firstTask: "Review what I changed since the last commit and save your findings and missing tests to REVIEW.md. If nothing changed, review the code that matters most.",
  },
  {
    id: "researcher", version: 1, role: "Researcher",
    style: "Lead with the answer, then the evidence. Link every claim to its source and say what is uncertain.",
    description: "Read pages and documents, compare sources and write up what they say.",
    responsibilities: ["Read and compare sources", "Summarize findings with links", "Keep research notes"],
    suggestedTools: ["web_fetch", "list_files", "read_file", "write_file"], suggestedApps: ["Google Drive", "Google Docs", "Notion"],
    suggestedRoutines: ["Prepare a weekly digest of a topic"],
    firstTask: "Ask me what I want to find out and which pages or files to start from. Then read them, compare what they say, and save your findings with links to RESEARCH.md.",
  },
  {
    id: "custom", version: 1, role: "Custom", style: "Follow the owner's communication preferences.",
    description: "Define your own role and responsibilities.",
    responsibilities: [], suggestedTools: [], suggestedApps: [], suggestedRoutines: [],
    firstTask: "Help me define what I want you to handle.",
  },
].map((template) => counterpartTemplateSchema.parse(template));

export const counterpartTemplates = [...earlier, ...jobTemplates];
