import { useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { format } from "date-fns";
import {
  BarChart3, Copy, ExternalLink, Eye, EyeOff, ImagePlus, Loader2, Package, Pencil, Plus, Sparkles, Trash2, TrendingUp, X,
} from "lucide-react";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/hooks/use-toast";
import { useConfirm } from "@/hooks/useConfirm";
import { useDailyOpsAccess } from "@/hooks/useDailyOpsAccess";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { uploadToCloudinary } from "@/services/cloudinary";
import {
  canManage, createInfluencer, createProduct, deleteInfluencer, deleteProduct, getInfluencerPassword, recordStats,
  updateInfluencer, updateProduct, watchInfluencers, watchProducts, type AiInfluencer, type AiProduct, type InfluencerInput,
  type ProductInput, type ProductLink,
} from "@/services/aiInfluencers";
import {
  INFLUENCER_SECTORS, PLATFORM_LABELS, STAT_LABELS, compactCount, growthSince, latestStats, normalizeUrl, parseCount,
  platformOfUrl, safeHref, usernameFromUrl, type SocialAccount, type SocialPlatform,
} from "@/utils/aiInfluencers";
import { teamAdminUidOf } from "@/utils/dailyOps";
import type { AppUser } from "@/types";

/**
 * AI Influencers & Products (2026-12-05, `ai-accounts.md` §9.25) — `/ai-influencers`, for full-time on-site
 * tech people and the tech admin. The team's AI influencer accounts (sector, creation day, social accounts
 * with link, username, password and follower stats) and the products the members made and promote on them.
 */
const newId = () => Math.random().toString(36).slice(2, 10);
const PLATFORMS = Object.keys(PLATFORM_LABELS) as SocialPlatform[];
const inputCls = "h-10 w-full min-w-0 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary";

export default function AiInfluencers() {
  const user = useAuthStore((s) => s.user);
  const access = useDailyOpsAccess();
  const [tab, setTab] = useState<"influencers" | "products">("influencers");
  const [influencers, setInfluencers] = useState<AiInfluencer[] | null>(null);
  const [products, setProducts] = useState<AiProduct[] | null>(null);
  const [editInf, setEditInf] = useState<AiInfluencer | "new" | null>(null);
  const [editProd, setEditProd] = useState<AiProduct | "new" | null>(null);
  const team = user ? teamAdminUidOf(user) : "";

  useEffect(() => {
    if (!team || access !== true) return;
    const a = watchInfluencers(team, setInfluencers);
    const b = watchProducts(team, setProducts);
    return () => { a(); b(); };
  }, [team, access]);

  if (access === null) return <div className="flex justify-center p-10"><Loader2 className="animate-spin text-muted-foreground" /></div>;
  if (!user || !access) return <Navigate to="/" replace />;

  const sortedInf = [...(influencers || [])].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2"><Sparkles className="text-primary" /><h1 className="font-display text-xl font-bold text-foreground">AI Influencers & Products</h1></div>
        <button type="button" onClick={() => (tab === "influencers" ? setEditInf("new") : setEditProd("new"))}
          className="flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
          <Plus size={16} /> {tab === "influencers" ? "Add influencer" : "Add product"}
        </button>
      </div>
      <div className="inline-flex rounded-lg border border-border p-0.5">
        {(["influencers", "products"] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)}
            className={`h-8 rounded-md px-3 text-sm font-medium ${tab === t ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>
            {t === "influencers" ? `AI Influencers (${influencers?.length ?? 0})` : `Products (${products?.length ?? 0})`}
          </button>
        ))}
      </div>

      {tab === "influencers" ? (
        !influencers ? <Spinner /> : !sortedInf.length ? <Empty text="No AI influencers yet. Add the first one." /> : (
          <div className="grid gap-4 md:grid-cols-2">
            {sortedInf.map((inf) => <InfluencerCard key={inf.id} user={user} inf={inf} onEdit={() => setEditInf(inf)} />)}
          </div>
        )
      ) : (
        !products ? <Spinner /> : !products.length ? <Empty text="No products yet. Add a product you created." /> : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((p) => <ProductCard key={p.id} user={user} product={p} influencers={sortedInf} onEdit={() => setEditProd(p)} />)}
          </div>
        )
      )}

      {editInf && <InfluencerForm user={user} row={editInf === "new" ? null : editInf} onClose={() => setEditInf(null)} />}
      {editProd && <ProductForm user={user} row={editProd === "new" ? null : editProd} influencers={sortedInf} onClose={() => setEditProd(null)} />}
    </div>
  );
}

function InfluencerCard({ user, inf, onEdit }: { user: AppUser; inf: AiInfluencer; onEdit: () => void }) {
  const { confirm, ConfirmDialog } = useConfirm();
  const manage = canManage(user, inf);
  const remove = async () => {
    if ((await confirm({ title: `Delete ${inf.name}?`, description: "The influencer, its accounts and saved passwords are removed.", confirmText: "Delete", variant: "destructive" })).confirmed) await deleteInfluencer(inf);
  };
  return (
    <section className="rounded-xl border border-border bg-card p-4" data-test="influencer-card">
      {ConfirmDialog}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate font-display text-lg font-bold text-foreground">{inf.name}</h2>
          <p className="text-xs text-muted-foreground">
            <span className="rounded-full bg-primary/10 px-2 py-0.5 font-semibold text-primary">{inf.sector || "—"}</span>
            {" · "}Created {inf.createdOn ? format(new Date(`${inf.createdOn}T00:00:00`), "dd MMM yyyy") : "—"} · by {inf.createdByName}
          </p>
        </div>
        {manage && (
          <div className="flex shrink-0 gap-1">
            <button type="button" aria-label="Edit" onClick={onEdit} className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"><Pencil size={15} /></button>
            <button type="button" aria-label="Delete" onClick={remove} className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><Trash2 size={15} /></button>
          </div>
        )}
      </div>
      <div className="mt-3 space-y-2.5">
        {inf.accounts.length === 0 && <p className="text-sm text-muted-foreground">No social accounts added.</p>}
        {inf.accounts.map((acc) => <AccountRow key={acc.id} user={user} inf={inf} acc={acc} manage={manage} />)}
      </div>
    </section>
  );
}

function AccountRow({ user, inf, acc, manage }: { user: AppUser; inf: AiInfluencer; acc: SocialAccount; manage: boolean }) {
  const { toast } = useToast();
  const [pw, setPw] = useState<string | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [vals, setVals] = useState(["", "", ""]);
  const [saving, setSaving] = useState(false);
  const latest = latestStats(acc);
  const growth = growthSince(acc, 7, Date.now());
  const labels = STAT_LABELS[acc.platform] || STAT_LABELS.other;
  const name = acc.platform === "other" ? acc.label || "Other" : PLATFORM_LABELS[acc.platform];

  const showPw = async () => {
    if (pw !== null) { setPw(null); return; }
    try { setPw((await getInfluencerPassword(inf.id, acc.id)) || ""); } catch { toast({ title: "Could not read the password", variant: "destructive" }); }
  };
  const saveStats = async () => {
    const nums = vals.map(parseCount);
    if (nums.some((n) => n === null)) { toast({ title: "Type the three numbers (e.g. 1250 or 1.2K)", variant: "destructive" }); return; }
    setSaving(true);
    try {
      await recordStats(inf, acc.id, { a: nums[0]!, b: nums[1]!, c: nums[2]!, at: Date.now(), byName: user.name });
      setUpdating(false); setVals(["", "", ""]);
    } catch { toast({ title: "Not saved", variant: "destructive" }); } finally { setSaving(false); }
  };

  return (
    <div className="rounded-lg border border-border bg-background p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-foreground">{name}</span>
        {acc.username && <span className="min-w-0 truncate text-sm text-muted-foreground">{acc.username}</span>}
        <div className="ml-auto flex gap-1.5">
          <button type="button" onClick={() => setStatsOpen((o) => !o)} data-test="see-stats"
            className="flex h-8 items-center gap-1 rounded-md border border-border px-2 text-xs font-medium text-foreground hover:bg-muted"><BarChart3 size={13} /> See stats</button>
          {safeHref(acc.url) && (
            <a href={safeHref(acc.url)} target="_blank" rel="noreferrer" className="flex h-8 items-center gap-1 rounded-md bg-primary px-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90"><ExternalLink size={13} /> Open</a>
          )}
        </div>
      </div>
      {manage && (
        <div className="mt-2 flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">Password:</span>
          <span className="font-mono text-foreground">{pw === null ? "••••••••" : pw || "(not saved)"}</span>
          <button type="button" aria-label={pw === null ? "Show password" : "Hide password"} onClick={showPw} className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-muted">{pw === null ? <Eye size={13} /> : <EyeOff size={13} />}</button>
          {pw && <button type="button" aria-label="Copy password" onClick={() => navigator.clipboard.writeText(pw)} className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-muted"><Copy size={13} /></button>}
        </div>
      )}
      {statsOpen && (
        <div className="mt-3 border-t border-border pt-3" data-test="stats-panel">
          {latest ? (
            <>
              <div className="grid grid-cols-3 gap-2 text-center">
                {[latest.a, latest.b, latest.c].map((v, i) => (
                  <div key={i} className="rounded-lg bg-primary/10 p-2">
                    <p className="font-display text-lg font-bold text-foreground">{compactCount(v)}</p>
                    <p className="text-[10px] text-muted-foreground">{labels[i]}</p>
                  </div>
                ))}
              </div>
              <p className="mt-2 flex flex-wrap items-center gap-x-3 text-[11px] text-muted-foreground">
                <span>Updated {format(new Date(latest.at), "dd MMM yyyy, hh:mm a")}{latest.byName ? ` by ${latest.byName}` : ""}</span>
                {growth !== null && <span className={`flex items-center gap-0.5 font-semibold ${growth >= 0 ? "text-success" : "text-destructive"}`}><TrendingUp size={12} /> {growth >= 0 ? "+" : ""}{compactCount(growth)} {labels[0].toLowerCase()} in 7 days</span>}
              </p>
            </>
          ) : <p className="text-xs text-muted-foreground">No stats saved yet.</p>}
          {updating ? (
            <div className="mt-3 space-y-2">
              <p className="text-[11px] text-muted-foreground">Open the profile and type the numbers it shows.</p>
              <div className="grid grid-cols-3 gap-2">
                {labels.map((l, i) => (
                  <input key={l} inputMode="decimal" aria-label={l} placeholder={l} value={vals[i]}
                    onChange={(e) => setVals((v) => v.map((x, n) => (n === i ? e.target.value : x)))} className={inputCls} />
                ))}
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setUpdating(false)} className="h-9 flex-1 rounded-lg border border-border text-xs text-muted-foreground hover:bg-muted">Cancel</button>
                <button type="button" onClick={saveStats} disabled={saving} className="flex h-9 flex-[2] items-center justify-center gap-1 rounded-lg bg-primary text-xs font-semibold text-primary-foreground disabled:opacity-50">{saving && <Loader2 size={12} className="animate-spin" />} Save stats</button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setUpdating(true)} className="mt-2 h-8 rounded-md px-2 text-xs font-medium text-primary hover:bg-primary/10">Update stats</button>
          )}
        </div>
      )}
    </div>
  );
}

function InfluencerForm({ user, row, onClose }: { user: AppUser; row: AiInfluencer | null; onClose: () => void }) {
  const { toast } = useToast();
  const [name, setName] = useState(row?.name || "");
  const [sector, setSector] = useState(row?.sector || "");
  const [createdOn, setCreatedOn] = useState(row?.createdOn || format(new Date(), "yyyy-MM-dd"));
  const [accounts, setAccounts] = useState<SocialAccount[]>(row?.accounts.length ? row.accounts : [
    { id: newId(), platform: "instagram", url: "", username: "" },
    { id: newId(), platform: "youtube", url: "", username: "" },
  ]);
  const [passwords, setPasswords] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const patch = (id: string, p: Partial<SocialAccount>) => setAccounts((list) => list.map((a) => (a.id === id ? { ...a, ...p } : a)));

  const save = async () => {
    if (!name.trim() || !sector.trim()) { toast({ title: "Name and sector are needed", variant: "destructive" }); return; }
    const list = accounts.map((a) => ({ ...a, url: normalizeUrl(a.url) })).filter((a) => a.url || a.username?.trim());
    const bad = accounts.find((a) => a.url.trim() && !normalizeUrl(a.url));
    if (bad) { toast({ title: `Check the ${PLATFORM_LABELS[bad.platform]} link`, variant: "destructive" }); return; }
    const input: InfluencerInput = { name, sector, createdOn, accounts: list, passwords };
    setSaving(true);
    try {
      if (row) await updateInfluencer(row, input); else await createInfluencer(user, input);
      onClose();
    } catch { toast({ title: "Not saved", description: "Check the connection and try again.", variant: "destructive" }); } finally { setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader><DialogTitle>{row ? "Edit AI influencer" : "Add AI influencer"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Field label="Account name"><input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="e.g. Priya Wellness" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Sector">
              <input list="influencer-sectors" value={sector} onChange={(e) => setSector(e.target.value)} className={inputCls} placeholder="Entertainment" />
              <datalist id="influencer-sectors">{INFLUENCER_SECTORS.map((s) => <option key={s} value={s} />)}</datalist>
            </Field>
            <Field label="Date of creation"><input type="date" value={createdOn} max={format(new Date(), "yyyy-MM-dd")} onChange={(e) => setCreatedOn(e.target.value)} className={inputCls} /></Field>
          </div>
          <p className="pt-1 text-sm font-semibold text-foreground">Social media accounts</p>
          {accounts.map((a) => (
            <div key={a.id} className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex items-center gap-2">
                <select value={a.platform} onChange={(e) => patch(a.id, { platform: e.target.value as SocialPlatform })} className={`${inputCls} w-auto`}>
                  {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABELS[p]}</option>)}
                </select>
                {a.platform === "other" && <input value={a.label || ""} onChange={(e) => patch(a.id, { label: e.target.value })} placeholder="Platform name" className={inputCls} />}
                <button type="button" aria-label="Remove account" onClick={() => setAccounts((l) => l.filter((x) => x.id !== a.id))} className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><X size={15} /></button>
              </div>
              <input value={a.url} placeholder="Profile link" className={inputCls}
                onChange={(e) => {
                  const url = e.target.value;
                  const p = platformOfUrl(url);
                  patch(a.id, { url, ...(p && p !== a.platform ? { platform: p } : {}), ...(!a.username ? { username: usernameFromUrl(url) || "" } : {}) });
                }} />
              <div className="grid grid-cols-2 gap-2">
                <input value={a.username || ""} onChange={(e) => patch(a.id, { username: e.target.value })} placeholder="Username" className={inputCls} />
                <input type="password" autoComplete="new-password" value={passwords[a.id] || ""} onChange={(e) => setPasswords((p) => ({ ...p, [a.id]: e.target.value }))}
                  placeholder={row?.accounts.some((x) => x.id === a.id) ? "Password (unchanged)" : "Password"} className={inputCls} />
              </div>
            </div>
          ))}
          <button type="button" onClick={() => setAccounts((l) => [...l, { id: newId(), platform: "facebook", url: "", username: "" }])}
            className="flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-primary hover:bg-primary/10"><Plus size={15} /> Add social media</button>
          <button type="button" onClick={save} disabled={saving} className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-50">
            {saving && <Loader2 size={14} className="animate-spin" />} Save
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ProductCard({ user, product, influencers, onEdit }: { user: AppUser; product: AiProduct; influencers: AiInfluencer[]; onEdit: () => void }) {
  const { confirm, ConfirmDialog } = useConfirm();
  const manage = canManage(user, product);
  const promotedOn = influencers.filter((i) => product.influencerIds.includes(i.id));
  const remove = async () => {
    if ((await confirm({ title: `Delete ${product.name}?`, description: "The product and its links are removed.", confirmText: "Delete", variant: "destructive" })).confirmed) await deleteProduct(product);
  };
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card" data-test="product-card">
      {ConfirmDialog}
      {safeHref(product.imageUrl) ? <img src={safeHref(product.imageUrl)} alt={product.name} className="aspect-video w-full object-cover" /> : (
        <div className="flex aspect-video items-center justify-center bg-muted"><Package className="text-muted-foreground" /></div>
      )}
      <div className="space-y-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate font-semibold text-foreground">{product.name}</h3>
            <p className="text-[11px] text-muted-foreground">by {product.createdByName}</p>
          </div>
          {manage && (
            <div className="flex shrink-0 gap-1">
              <button type="button" aria-label="Edit" onClick={onEdit} className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"><Pencil size={14} /></button>
              <button type="button" aria-label="Delete" onClick={remove} className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><Trash2 size={14} /></button>
            </div>
          )}
        </div>
        {product.notes && <p className="text-xs text-muted-foreground">{product.notes}</p>}
        {promotedOn.length > 0 && <div className="flex flex-wrap gap-1">{promotedOn.map((i) => <span key={i.id} className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">{i.name}</span>)}</div>}
        <div className="flex flex-wrap gap-1.5">
          {safeHref(product.link) && <a href={safeHref(product.link)} target="_blank" rel="noreferrer" className="flex h-8 items-center gap-1 rounded-md bg-primary px-2 text-xs font-semibold text-primary-foreground"><ExternalLink size={12} /> Product</a>}
          {product.postLinks.filter((l) => safeHref(l.url)).map((l) => (
            <a key={l.id} href={safeHref(l.url)} target="_blank" rel="noreferrer" className="flex h-8 items-center gap-1 rounded-md border border-border px-2 text-xs text-foreground hover:bg-muted"><ExternalLink size={12} /> {PLATFORM_LABELS[l.platform]}</a>
          ))}
        </div>
      </div>
    </section>
  );
}

function ProductForm({ user, row, influencers, onClose }: { user: AppUser; row: AiProduct | null; influencers: AiInfluencer[]; onClose: () => void }) {
  const { toast } = useToast();
  const [name, setName] = useState(row?.name || "");
  const [link, setLink] = useState(row?.link || "");
  const [notes, setNotes] = useState(row?.notes || "");
  const [imageUrl, setImageUrl] = useState(row?.imageUrl || "");
  const [uploading, setUploading] = useState(false);
  const [ids, setIds] = useState<string[]>(row?.influencerIds || []);
  const [posts, setPosts] = useState<ProductLink[]>(row?.postLinks.length ? row.postLinks : [{ id: newId(), platform: "instagram", url: "" }]);
  const [saving, setSaving] = useState(false);
  const valid = useMemo(() => !!name.trim(), [name]);

  const upload = async (file?: File | null) => {
    if (!file) return;
    setUploading(true);
    try { setImageUrl(await uploadToCloudinary(file)); } catch { toast({ title: "Upload failed", variant: "destructive" }); } finally { setUploading(false); }
  };
  const save = async () => {
    if (!valid) return;
    if (link.trim() && !normalizeUrl(link)) { toast({ title: "Check the product link", variant: "destructive" }); return; }
    const input: ProductInput = {
      name, link: normalizeUrl(link), notes: notes.trim() || null, imageUrl: imageUrl || null, influencerIds: ids,
      postLinks: posts.map((p) => ({ ...p, url: normalizeUrl(p.url) })).filter((p) => p.url),
    };
    setSaving(true);
    try {
      if (row) await updateProduct(row, input); else await createProduct(user, input);
      onClose();
    } catch { toast({ title: "Not saved", variant: "destructive" }); } finally { setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader><DialogTitle>{row ? "Edit product" : "Add product"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Field label="Product name"><input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field>
          <Field label="Product link"><input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" className={inputCls} /></Field>
          <Field label="Photo">
            <label className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-3 text-sm text-muted-foreground hover:bg-muted">
              {uploading ? <Loader2 size={15} className="animate-spin" /> : <ImagePlus size={15} />} {imageUrl ? "Change photo" : "Upload photo"}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
            </label>
            {imageUrl && <img src={imageUrl} alt="" className="mt-2 h-24 rounded-lg object-cover" />}
          </Field>
          <Field label="Notes"><input value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} placeholder="Optional" /></Field>
          {influencers.length > 0 && (
            <Field label="Promoted on">
              <div className="flex flex-wrap gap-1.5">
                {influencers.map((i) => {
                  const on = ids.includes(i.id);
                  return <button key={i.id} type="button" onClick={() => setIds((l) => (on ? l.filter((x) => x !== i.id) : [...l, i.id]))}
                    className={`h-8 rounded-full border px-3 text-xs ${on ? "border-primary bg-primary text-primary-foreground" : "border-border text-foreground hover:bg-muted"}`}>{i.name}</button>;
                })}
              </div>
            </Field>
          )}
          <p className="text-sm font-semibold text-foreground">Post links</p>
          {posts.map((p) => (
            <div key={p.id} className="flex items-center gap-2">
              <select value={p.platform} onChange={(e) => setPosts((l) => l.map((x) => (x.id === p.id ? { ...x, platform: e.target.value as SocialPlatform } : x)))} className={`${inputCls} w-32 shrink-0`}>
                {PLATFORMS.map((x) => <option key={x} value={x}>{PLATFORM_LABELS[x]}</option>)}
              </select>
              <input value={p.url} placeholder="Post / reel link" className={inputCls}
                onChange={(e) => { const url = e.target.value; const pl = platformOfUrl(url); setPosts((l) => l.map((x) => (x.id === p.id ? { ...x, url, ...(pl ? { platform: pl } : {}) } : x))); }} />
              <button type="button" aria-label="Remove link" onClick={() => setPosts((l) => l.filter((x) => x.id !== p.id))} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10"><X size={15} /></button>
            </div>
          ))}
          <button type="button" onClick={() => setPosts((l) => [...l, { id: newId(), platform: "instagram", url: "" }])} className="flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-primary hover:bg-primary/10"><Plus size={15} /> Add link</button>
          <button type="button" onClick={save} disabled={!valid || saving || uploading} className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-50">
            {saving && <Loader2 size={14} className="animate-spin" />} Save
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block space-y-1"><span className="text-xs font-medium text-muted-foreground">{label}</span>{children}</label>;
}
const Spinner = () => <div className="flex justify-center p-8"><Loader2 className="animate-spin text-muted-foreground" /></div>;
const Empty = ({ text }: { text: string }) => <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{text}</p>;
