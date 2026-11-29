export class PortalError extends Error {
  constructor(status, message, { category = null, retryAfter = 0, providerStatus = null } = {}) {
    super(message)
    this.status = status
    this.category = category
    this.retryAfter = retryAfter
    this.providerStatus = providerStatus
  }
}
export const messages = {
  auth: 'انتهت الجلسة أو لم يتم تسجيل الدخول. يرجى تسجيل الدخول مجددًا.',
  permission: 'لا يمكن عرض هذا السجل ضمن صلاحيات حسابك.',
  invalid: 'تعذر معالجة الطلب. يرجى التحقق من البيانات والمحاولة مجددًا.',
  rate: 'وصل المساعد إلى حد الاستخدام مؤقتًا. يرجى الانتظار قبل المحاولة مجددًا.',
  busy: 'خدمة الذكاء الاصطناعي مزدحمة مؤقتًا لدى المزوّد. يرجى إعادة المحاولة بعد لحظات.',
  network: 'تعذر الاتصال بالمساعد الآن. يرجى المحاولة بعد قليل.',
  timeout: 'استغرق الرد وقتًا أطول من المعتاد. يرجى المحاولة مجددًا.',
  unavailable: 'خدمة المساعد غير متاحة حاليًا. يرجى المحاولة بعد قليل.',
  empty: 'لم أتمكن من إعداد توصية موثوقة. يمكن متابعة السجلات المتاحة أو إعادة صياغة السؤال.',
}
