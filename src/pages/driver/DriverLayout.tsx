import { Outlet } from 'react-router-dom';
import { DriverBottomNavigation } from './components/DriverBottomNavigation';
import { DriverHeader } from './components/DriverHeader';

export function DriverLayout() {
  return (
    <div className="min-h-screen bg-[var(--spotza-warm-white)] text-[var(--spotza-text-primary)]">
      <DriverHeader />
      <main className="pb-20 md:pb-12">
        <Outlet />
      </main>
      <DriverBottomNavigation />
    </div>
  );
}
