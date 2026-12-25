import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { forgetUpdateMark } from "@/services/appUpdate";
import { reloadWhenDeployed } from "@/services/deploymentReload";
import "@/index.css";
import MoneyApp from "@/money/MoneyApp";
import { warmAtStart } from "@/money/face";
import "@/money/app.css"; // after the page's own styles, which it adds to

/** The DTS Money app's own entry (`money.html`). DTS-OS starts in `src/main.tsx` and knows nothing of this. */
forgetUpdateMark(); // before the router reads the address
warmAtStart();
reloadWhenDeployed({ onAnyFailedFetch: false });
createRoot(document.getElementById("root")!).render(<BrowserRouter><MoneyApp /></BrowserRouter>);
