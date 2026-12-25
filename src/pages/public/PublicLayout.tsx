import { Outlet } from 'react-router-dom';
import { PublicFooter } from './components/PublicFooter';
import { PublicHeader } from './components/PublicHeader';

export function PublicLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--spotza-warm-white)] text-[var(--spotza-text-primary)]">
      <PublicHeader />
      <main className="flex-1">
        <Outlet />
      </main>
      <PublicFooter />
    </div>
  );
}
