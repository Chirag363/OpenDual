/** The tools every install has, in plain words, for Settings. A test keeps the names in step with the host's. */
export const builtInTools: Record<string, { label: string; detail: string; alwaysAsks?: true }> = {
  current_time: { label: "Check the time", detail: "Reads this computer's clock and time zone" },
  read_notes: { label: "Read notes", detail: "Reads the notes it saved for you" },
  write_note: { label: "Save a note", detail: "Adds a line to your notes" },
  recall: { label: "Search memory", detail: "Looks through saved facts and earlier chats" },
  remember: { label: "Remember a fact", detail: "Saves something about you for later chats" },
  forget: { label: "Forget a fact", detail: "Deletes one saved fact" },
  schedule_routine: { label: "Schedule an automation", detail: "Runs a recurring task in this chat at the time you choose" },
  remind_me: { label: "Set a reminder", detail: "Messages you in the chat at a time you choose", alwaysAsks: true },
  prepare_meeting: { label: "Prepare for a meeting", detail: "Gathers what it remembers shortly before the start" },
  record_commitment: { label: "Track a promise", detail: "Notes what you promised, to whom and by when", alwaysAsks: true },
  list_files: { label: "List files", detail: "Shows what is in your project folder" },
  read_file: { label: "Read a file", detail: "Opens text files in your project folder" },
  write_file: { label: "Save a file", detail: "Creates or replaces a file in your project folder" },
  git_changes: { label: "Read code changes", detail: "Shows what changed in your project since the last commit" },
  web_fetch: { label: "Open a web page", detail: "Reads a public page by its address" },
  run_shell: { label: "Run a command", detail: "Runs one command in your project folder", alwaysAsks: true },
};
