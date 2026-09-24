import { Link, useLocation, useParams } from 'react-router-dom';
import { Layout } from '@/components/Layout';
import { StreamerHrDetail } from '@/streamers/components/StreamerHrDetail';
import { stableStreamerId, streamerReturnTarget } from '@/streamers/lib/detail-link';

export function StreamerDetailView() {
  const { streamerId } = useParams(), location = useLocation(), id = stableStreamerId(streamerId);
  const returnTo = streamerReturnTarget(new URLSearchParams(location.search).get('returnTo'));
  return <Layout>{id ? <StreamerHrDetail key={id} id={id} returnTo={returnTo}/> : <section className="mx-auto max-w-xl space-y-3 p-5">
    <h1 className="font-semibold">请重新选择主播</h1>
    <p role="alert" className="text-sm text-ed-muted">旧姓名链接不能可靠识别档案，请返回主播管理选择。不会按同名自动跳转。</p>
    <Link className="inline-flex min-h-11 items-center text-ed-primary underline" to={returnTo}>返回主播管理</Link>
  </section>}</Layout>;
}
