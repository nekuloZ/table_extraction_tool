import { useEffect, useState } from "react";
import { accountProductApi } from "../accountProductApi";
import { productError } from "../accountProductPeriodModel";

export function OperatingProductsManager({ products, onChange, onProtectionChange }) {
  const [name, setName] = useState("");
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState("");
  useEffect(() => { onProtectionChange({ dirty: Boolean(name.trim()), busy: saving, uncertain: false }); }, [name, saving, onProtectionChange]);
  async function save(event) {
    event.preventDefault(); if (saving) return;
    setSaving(true); setError(null); setMessage("");
    try {
      const product = editing ? await accountProductApi.rename(editing, name.trim()) : await accountProductApi.create(name.trim());
      onChange(editing ? products.map(p => String(p.id) === String(editing) ? product : p) : [...products, product]);
      setName(""); setEditing(null); setMessage("经营品已保存。改名不改变 ID 和日期归属。");
    } catch (err) { setError(err); } finally { setSaving(false); }
  }
  return <section className="ap-editor" aria-label="管理经营品">
    <div className="ap-section-heading"><h3>管理经营品</h3><span className="ap-note">稳定 ID · 名称唯一</span></div>
    <p className="ap-note">仅维护经营品名称，不删除或合并已有经营品。</p>
    <div className="ap-products">{products.map(p => <div key={p.id}><span><strong>{p.name}</strong><small>#{p.id}</small></span>
      <button className="ap-button" type="button" disabled={saving || Boolean(name.trim())} onClick={() => { setEditing(p.id); setName(p.name); setError(null); }}>改名</button></div>)}</div>
    <form onSubmit={save} className="ap-toolbar">
      <label className="ap-grow">{editing ? "经营品新名称" : "新增经营品"}<input value={name} onChange={e => setName(e.target.value)} disabled={saving} required maxLength={30} /></label>
      <button className="ap-button ap-primary" disabled={saving || !name.trim()}>{saving ? "保存中…" : "保存经营品"}</button>
      {editing && <button className="ap-button" type="button" disabled={saving} onClick={() => { setName(""); setEditing(null); }}>取消改名</button>}
    </form>
    {error && <p role="alert" className="ap-error">{productError(error)} 若新增请求断网，可重新打开管理经营品核对，唯一名称约束会阻止重复创建。</p>}
    {message && <p role="status" className="text-ed-success">{message}</p>}
  </section>;
}
