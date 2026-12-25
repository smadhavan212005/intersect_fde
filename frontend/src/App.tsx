import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth';
import { Loading } from './components/ui';
import Login from './pages/Login';
import BdmShell from './pages/bdm/BdmShell';
import Today from './pages/bdm/Today';
import Plan from './pages/bdm/Plan';
import Shops from './pages/bdm/Shops';
import OutletPage from './pages/bdm/OutletPage';
import VisitPage from './pages/bdm/VisitPage';
import Me from './pages/bdm/Me';

// Admin and store screens are separate bundles: a BDM's phone never downloads them.
const AdminApp = lazy(() => import('./pages/admin/AdminApp'));
const StoreApp = lazy(() => import('./pages/store/StoreApp'));

export default function App() {
  return (
    <AuthProvider fallback={<Login />}>
      <Routed />
    </AuthProvider>
  );
}

function Routed() {
  const { user } = useAuth();
  if (user!.role === 'admin' || user!.role === 'store') {
    const Screen = user!.role === 'admin' ? AdminApp : StoreApp;
    return (
      <Suspense fallback={<div className="screen"><Loading /></div>}>
        <Screen />
      </Suspense>
    );
  }
  return (
    <Routes>
      <Route element={<BdmShell />}>
        <Route index element={<Today />} />
        <Route path="plan" element={<Plan />} />
        <Route path="shops" element={<Shops />} />
        <Route path="shops/:id" element={<OutletPage />} />
        <Route path="visit" element={<VisitPage />} />
        <Route path="me" element={<Me />} />
        <Route path="*" element={<Today />} />
      </Route>
    </Routes>
  );
}
