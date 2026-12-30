import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Renders commissioner-written Markdown (news, rules). Raw HTML is ignored,
 * so nothing typed into a post can run as code on the site.
 * `paper` is for long reading: dark text for a white page.
 */
export function Markdown({ children, paper = false }: { children: string; paper?: boolean }) {
  return (
    <div className={paper ? "prose-lod paper" : "prose-lod"}>
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown>
    </div>
  );
}
