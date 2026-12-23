// The servers in Settings, MCP servers. Each one works with what OpenDual can do today: no sign-in, or a token pasted
// once and sent as a Bearer token. Servers that only sign in through a browser are left out. Checked 22 December 2026.
export interface McpPreset {
  /** The name it is saved under. */
  name: string;
  title: string; about: string;
  /** Missing for a server the owner runs: they enter its address. */
  url?: string;
  /** The file in logos, when it is not `name`. */
  logo?: string;
  token: "none" | "optional" | "required";
  tokenUrl?: string;
}

export const mcpPresets: McpPreset[] = [
  { name: "openmeet", title: "OpenMeet", about: "Join Google Meet and Zoom calls", token: "required", tokenUrl: "https://github.com/Chirag363/OpenMeet/blob/main/integrations/opendual/README.md" },
  { name: "exa", title: "Exa", about: "Search the web and read pages", url: "https://mcp.exa.ai/mcp", token: "none" },
  { name: "firecrawl", title: "Firecrawl", about: "Read whole websites", url: "https://mcp.firecrawl.dev/v2/mcp", token: "optional", tokenUrl: "https://www.firecrawl.dev/app/api-keys" },
  { name: "jina", title: "Jina", about: "Read pages and search papers", url: "https://mcp.jina.ai/v1", token: "optional", tokenUrl: "https://jina.ai/api-dashboard" },
  { name: "coingecko", title: "CoinGecko", about: "Crypto prices and markets", url: "https://mcp.api.coingecko.com/mcp", token: "none" },
  { name: "context7", title: "Context7", about: "Current docs for code libraries", url: "https://mcp.context7.com/mcp", token: "none" },
  { name: "deepwiki", title: "DeepWiki", about: "Ask about GitHub projects", url: "https://mcp.deepwiki.com/mcp", token: "none" },
  { name: "grep", title: "Grep by Vercel", about: "Find code examples on GitHub", url: "https://mcp.grep.app", logo: "vercel", token: "none" },
  { name: "huggingface", title: "Hugging Face", about: "Models, datasets and Spaces", url: "https://huggingface.co/mcp", logo: "hugging_face", token: "optional", tokenUrl: "https://huggingface.co/settings/tokens" },
  { name: "microsoft-learn", title: "Microsoft Learn", about: "Microsoft and Azure docs", url: "https://learn.microsoft.com/api/mcp", logo: "microsoft", token: "none" },
  { name: "aws-knowledge", title: "AWS Knowledge", about: "AWS docs and advice", url: "https://knowledge-mcp.global.api.aws", logo: "aws", token: "none" },
  { name: "cloudflare-docs", title: "Cloudflare Docs", about: "Cloudflare docs", url: "https://docs.mcp.cloudflare.com/mcp", logo: "cloudflare", token: "none" },
  { name: "openai-docs", title: "OpenAI Docs", about: "OpenAI developer docs", url: "https://developers.openai.com/mcp", logo: "openai", token: "none" },
  { name: "claude-docs", title: "Claude Docs", about: "Claude developer docs", url: "https://platform.claude.com/docs/mcp", logo: "claude", token: "none" },
  { name: "svelte", title: "Svelte", about: "Svelte docs and code checks", url: "https://mcp.svelte.dev/mcp", token: "none" },
  { name: "astro", title: "Astro Docs", about: "Astro docs", url: "https://mcp.docs.astro.build/mcp", token: "none" },
  { name: "github", title: "GitHub", about: "Issues, code and pull requests", url: "https://api.githubcopilot.com/mcp/", token: "required", tokenUrl: "https://github.com/settings/personal-access-tokens" },
  { name: "linear", title: "Linear", about: "Issues and projects", url: "https://mcp.linear.app/mcp", token: "required", tokenUrl: "https://linear.app/settings/account/security" },
  { name: "stripe", title: "Stripe", about: "Payments and customers", url: "https://mcp.stripe.com", token: "required", tokenUrl: "https://dashboard.stripe.com/apikeys" },
  { name: "supabase", title: "Supabase", about: "Databases and projects", url: "https://mcp.supabase.com/mcp", token: "required", tokenUrl: "https://supabase.com/dashboard/account/tokens" },
  { name: "neon", title: "Neon", about: "Postgres databases", url: "https://mcp.neon.tech/mcp", token: "required", tokenUrl: "https://console.neon.tech/app/settings/api-keys" },
  { name: "apify", title: "Apify", about: "Collect data from websites", url: "https://mcp.apify.com", token: "required", tokenUrl: "https://console.apify.com/settings/integrations" },
  { name: "postman", title: "Postman", about: "API collections", url: "https://mcp.postman.com/mcp", token: "required", tokenUrl: "https://go.postman.co/settings/me/api-keys" },
  { name: "render", title: "Render", about: "Hosted services and logs", url: "https://mcp.render.com/mcp", token: "required", tokenUrl: "https://dashboard.render.com/settings#api-keys" },
];

export const presetLogo = ({ name, logo }: McpPreset) => logo ?? name;

/**
 * The preset an added server came from: by address, so a server of the owner's own with the same name gets no borrowed
 * logo. Only one that the owner runs, whose address can be anything, goes by its name.
 */
export const presetOf = (target: string, server?: string) => mcpPresets.find(({ url, name }) => url ? url === target : name === server);

export function findServers(query: string): McpPreset[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return mcpPresets.filter(({ name, title, about }) => words.every((word) => `${name} ${title} ${about}`.toLowerCase().includes(word)));
}
