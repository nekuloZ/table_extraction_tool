import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowRight, LogOut, Moon, Sun } from 'lucide-react';
import { api } from '@/api';
import useTheme from '../hooks/useTheme';
import { authorizationHref, callbackMessage, createEmployeeSessionController, loginDestination } from '../auth/employeeSession';
import '../auth/login.css';

export function LoginView() {
  const [query] = useSearchParams();
  const destination = loginDestination(query.get('returnPath'));
  const callbackError = callbackMessage(query.get('error'));
  const { theme, toggleTheme } = useTheme();
  const [session, setSession] = useState({ phase: 'checking', busy: false });
  const controller = useRef(null);
  useEffect(() => {
    const model = createEmployeeSessionController({ api });
    controller.current = model;
    const unsubscribe = model.subscribe(setSession);
    model.refresh();
    const refresh = () => { if (document.visibilityState === 'visible') model.refresh(); };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { unsubscribe(); model.dispose(); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  const authenticated = session.phase === 'authenticated';
  const unavailable = session.phase === 'unavailable';
  const denied = session.phase === 'denied';
  const checking = session.phase === 'checking';
  const message = checking ? '正在检查登录状态…' : unavailable ? '暂时无法连接登录服务，请稍后重试。' : denied ? '员工身份核验未通过，请联系管理员。' : session.message;
  return <div className="employee-login">
    <header className="employee-login-header">
      <span className="employee-login-brand"><span aria-hidden="true" className="employee-login-mark">播</span>直播工作台</span>
      <button type="button" className="employee-login-icon" onClick={toggleTheme} aria-label={theme === 'dark' ? '切换为浅色主题' : '切换为深色主题'}>
        {theme === 'dark' ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
      </button>
    </header>
    <main className="employee-login-main" id="main-content">
      <section className="employee-login-panel" data-session-state={session.phase} aria-labelledby="employee-login-title" aria-busy={checking || session.busy || session.checking || undefined}>
        <p className="employee-login-label">公司员工入口</p>
        <h1 id="employee-login-title">{authenticated ? '已登录' : '登录直播工作台'}</h1>
        <p className="employee-login-description">{authenticated ? <span className="employee-login-name">{session.user.name || '公司员工'}</span> : '使用公司飞书账号继续'}</p>
        {message && <p className="employee-login-feedback" role={unavailable || denied ? 'alert' : 'status'}>{message}</p>}
        {callbackError && !authenticated && !checking && <p className="employee-login-feedback" role="alert">{callbackError}</p>}
        {session.error && <p className="employee-login-feedback" role="alert">{session.error}</p>}
        <div className="employee-login-actions">
          {authenticated ? <>
            {session.busy || session.checking || session.error ? <button className="employee-login-primary" disabled>进入工作台 <ArrowRight size={18} aria-hidden="true" /></button> : <a className="employee-login-primary" href={destination}>进入工作台 <ArrowRight size={18} aria-hidden="true" /></a>}
            <button type="button" className="employee-login-secondary" disabled={session.busy} onClick={() => controller.current.logout()}><LogOut size={18} aria-hidden="true" />{session.busy ? '正在退出…' : '退出登录'}</button>
            {session.error && <button type="button" className="employee-login-secondary" onClick={() => controller.current.refresh()}>重新检查登录状态</button>}
          </> : checking ? <button className="employee-login-primary" disabled>正在检查…</button> : unavailable ? <button type="button" className="employee-login-primary" onClick={() => controller.current.refresh()}>重试</button> : <a className="employee-login-primary" href={authorizationHref(destination)}>飞书登录 <ArrowRight size={18} aria-hidden="true" /></a>}
        </div>
        <p className="employee-login-note">仅限本公司员工 · 登录最长保持 7 天</p>
      </section>
    </main>
  </div>;
}
