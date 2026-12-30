import { useEffect } from "react";

/** A public page about a person: its own tab title, and kept out of search engines (`vercel.json` says it in the headers too). */
export function usePublicPage(title: string) {
  useEffect(() => {
    const before = document.title;
    document.title = title;
    const robots = Object.assign(document.createElement("meta"), { name: "robots", content: "noindex, nofollow" });
    document.head.appendChild(robots);
    return () => { document.title = before; robots.remove(); };
  }, [title]);
}
