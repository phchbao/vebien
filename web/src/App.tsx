import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { HomePage } from './pages/HomePage';

const AccountPage = lazy(() => import('./pages/AccountPage'));
const EditorPage = lazy(() => import('./editor/EditorPage'));

export function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<p className="p-6">Đang mở…</p>}>
        <Routes>
          <Route path="/thiet-ke/:designId" element={<EditorPage />} />
          <Route path="/tai-khoan" element={<AccountPage />} />
          <Route path="*" element={<HomePage />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
