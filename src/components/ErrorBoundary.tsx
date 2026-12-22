import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'حدث خطأ غير متوقع في التطبيق.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: null });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      let friendlyMessage = 'حدث خطأ غير متوقع أثناء الاتصال أو العرض.';
      if (this.state.errorMessage?.includes('Missing or insufficient permissions')) {
        friendlyMessage =
          'لا تملك صلاحية تنفيذ هذه العملية على قاعدة البيانات السحابية. تأكد من تسجيل الدخول بحساب الإدارة المصرّح به.';
      } else if (this.state.errorMessage?.includes('Quota exceeded')) {
        friendlyMessage =
          'تم الوصول إلى الحد اليومي المجاني لقاعدة البيانات السحابية، سيتم إعادة ضبط الحصة غدًا.';
      }

      return (
        <div
          dir="rtl"
          className="min-h-screen flex items-center justify-center bg-[var(--theme-bg,#101116)] px-4 text-[var(--theme-text,#F4F1EC)]"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--theme-primary,#E60046)]/35 bg-[var(--theme-surface,#1C1E27)] p-6 sm:p-8 text-center space-y-4 shadow-2xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#E60066]/15 text-[#FF1A75]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h1 className="font-display text-lg font-bold">تعذر إكمال العملية</h1>
            <p className="text-xs leading-relaxed text-[var(--theme-text-secondary,#C8C3BA)]">{friendlyMessage}</p>
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-2 rounded-lg bg-[#E60066] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#FF1A75]"
            >
              <RotateCcw className="h-4 w-4" />
              <span>إعادة تحميل الصفحة</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
