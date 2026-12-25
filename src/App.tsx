import React, { Suspense, lazy } from 'react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { AuthProvider } from './context/AuthContext';
import { StoreProvider, useStore } from './context/StoreContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { CartDrawer } from './components/CartDrawer';
import { AuthModal } from './components/AuthModal';
import { PwaStatus } from './components/PwaControls';
import { MobileBottomNav } from './components/MobileBottomNav';
import { Home } from './pages/Home';
import { CookieBanner } from './components/CookieBanner';
import { MiniCartBar } from './components/MiniCartBar';
import { FloatingWhatsAppButton } from './components/FloatingWhatsAppButton';
import { AdminTableSkeleton, PageRouteSkeleton, ProductDetailSkeleton } from './components/Skeletons';
import { reportBoundaryCrash } from './utils/clientWatchdog';

const Shop = lazy(() => import('./pages/Shop').then(m => ({ default: m.Shop })));
const Categories = lazy(() => import('./pages/Categories').then(m => ({ default: m.Categories })));
const WishlistPage = lazy(() => import('./pages/WishlistPage').then(m => ({ default: m.WishlistPage })));
const ProductDetails = lazy(() => import('./pages/ProductDetails').then(m => ({ default: m.ProductDetails })));
const ContactUs = lazy(() => import('./pages/ContactUs').then(m => ({ default: m.ContactUs })));
const CartPage = lazy(() => import('./pages/CartPage').then(m => ({ default: m.CartPage })));
const Checkout = lazy(() => import('./pages/Checkout').then(m => ({ default: m.Checkout })));
const OrderSuccess = lazy(() => import('./pages/OrderSuccess').then(m => ({ default: m.OrderSuccess })));
const OrderDetails = lazy(() => import('./pages/OrderDetails').then(m => ({ default: m.OrderDetails })));
const OrderTracking = lazy(() => import('./pages/OrderTracking').then(m => ({ default: m.OrderTracking })));
const Profile = lazy(() => import('./pages/Profile').then(m => ({ default: m.Profile })));
const PolicyPage = lazy(() => import('./pages/PolicyPage').then(m => ({ default: m.PolicyPage })));
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage').then(m => ({ default: m.ResetPasswordPage })));
const UnsubscribePage = lazy(() => import('./pages/UnsubscribePage').then(m => ({ default: m.UnsubscribePage })));
const BreachReportPage = lazy(() => import('./pages/BreachReportPage').then(m => ({ default: m.BreachReportPage })));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard').then(m => ({ default: m.AdminDashboard })));

const StorefrontRouter: React.FC = () => {
  const { currentTab, selectedCategory, selectedProduct } = useStore();
  const routeKey =
    currentTab === 'product'
      ? `product-${selectedProduct?.id || ''}`
      : currentTab === 'shop'
        ? `shop-${selectedCategory || 'all'}`
        : currentTab;

  if (currentTab === 'admin') {
    return (
      <>
        <Suspense fallback={<div className="max-w-7xl mx-auto p-6"><AdminTableSkeleton rows={8} /></div>}>
          <AdminDashboard />
        </Suspense>
        <AuthModal />
      </>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-white">
      <PwaStatus />
      <Navbar />
      <main id="main-content" tabIndex={-1} key={routeKey} className="flex-1 qamar-page-enter focus:outline-none">
        {currentTab === 'home' && <Home />}
        <Suspense fallback={currentTab === 'product' ? <ProductDetailSkeleton /> : <PageRouteSkeleton />}>
          {currentTab === 'shop' && <Shop />}
          {currentTab === 'categories' && <Categories />}
          {currentTab === 'wishlist' && <WishlistPage />}
          {currentTab === 'product' && <ProductDetails />}
          {currentTab === 'contact' && <ContactUs />}
          {currentTab === 'cart' && <CartPage />}
          {currentTab === 'checkout' && <Checkout />}
          {currentTab === 'order-success' && <OrderSuccess />}
          {currentTab === 'order-details' && <OrderDetails />}
          {currentTab === 'track-order' && <OrderTracking />}
          {currentTab === 'profile' && <Profile />}
          {currentTab === 'reset-password' && <ResetPasswordPage />}
          {currentTab === 'unsubscribe' && <UnsubscribePage />}
          {currentTab === 'report-breach' && <BreachReportPage />}
          {(currentTab === 'terms' || currentTab === 'privacy' || currentTab === 'refund' || currentTab === 'shipping') && (
            <PolicyPage activePolicy={currentTab} />
          )}
        </Suspense>
      </main>
      <Footer />
      <MiniCartBar />
      <FloatingWhatsAppButton />
      <MobileBottomNav />
      <CookieBanner />
      <CartDrawer />
      <AuthModal />
      <SpeedInsights />
    </div>
  );
};

export class StoreErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    reportBoundaryCrash(error, info?.componentStack || undefined);
  }

  private handleRecover = async () => {
    try {
      if (typeof window !== 'undefined' && 'caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
    } catch {}
    if (typeof window !== 'undefined') window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div dir="rtl" className="min-h-screen flex items-center justify-center bg-[#fcfcfd] px-4 text-center">
          <div className="max-w-sm w-full bg-white border border-gray-200 rounded-3xl p-7 shadow-sm space-y-4">
            <h1 className="text-lg font-extrabold text-[#252a31]">يتوفر تحديث جديد للمتجر</h1>
            <p className="text-xs text-gray-600 leading-relaxed">
              يرجى إعادة تحميل الصفحة لتنظيف الكاش القديم وعرض أحدث نسخة من قمر للعطور.
            </p>
            <button
              type="button"
              onClick={this.handleRecover}
              className="w-full py-3 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-white font-bold text-sm transition"
            >
              تحديث الصفحة الآن
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  return (
    <StoreErrorBoundary>
      <AuthProvider>
        <StoreProvider>
          <StorefrontRouter />
        </StoreProvider>
      </AuthProvider>
    </StoreErrorBoundary>
  );
}

export default App;
