import { AuthProvider } from '@/src/app/AuthContext';
import { RoleProvider } from '@/src/app/RoleContext';
import { ErrorBoundary } from '@/src/components';
import { DriverStateProvider } from '@/src/pages/driver/context/DriverStateContext';
import { AppRouter } from '@/src/router';

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <RoleProvider>
          <DriverStateProvider>
            <AppRouter />
          </DriverStateProvider>
        </RoleProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
