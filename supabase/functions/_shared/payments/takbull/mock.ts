import type {
  TakbullApi,
  TakbullChargeTokenRequest,
  TakbullChargeTokenResult,
  TakbullCreateAccountRequest,
  TakbullCreateAccountResult,
  TakbullDocumentRequest,
  TakbullDocumentResult,
  TakbullDocumentSettings,
  TakbullOrder,
  TakbullOrderRequest,
  TakbullRedirectUrlResult,
  TakbullRefundRequest,
  TakbullTransaction,
  TakbullValidation,
} from "./client.ts";
import { minorToMajor } from '../../email-dist/money.js';
import { currencyOf } from "../../email-dist/currency.js";

/**
 * In-memory Takbull for tests and dev (TAKBULL_MOCK=true; never set in prod, see
 * supabase/edge-secrets.json). Same interface as the live client; it never reaches the
 * network. Keys starting with "invalid" are refused, so "Test connection" can be tried.
 */
export class MockTakbullApi implements TakbullApi {
  private seq = 0;
  readonly orders = new Map<string, TakbullOrderRequest & { transactionInternalNumber: string }>();
  readonly transactions = new Map<string, TakbullTransaction>();
  readonly documents: TakbullDocumentRequest[] = [];
  readonly refunds: TakbullRefundRequest[] = [];
  readonly tokenCharges: TakbullChargeTokenRequest[] = [];
  /** Each ChargeToken that went through: the uniqId and transaction its notice would carry. */
  readonly tokenOrders: Array<{ orderId: number | string; uniqId: string; transactionInternalNumber: string }> = [];
  readonly accounts: TakbullCreateAccountRequest[] = [];
  private settings: TakbullDocumentSettings = { DefaultDocumentType: 320, IsItemIncludeTax: true };

  constructor(private readonly apiKey: string = "mock") {}

  private next(): string {
    this.seq += 1;
    return String(this.seq).padStart(9, "0");
  }

  private checkKeys(): void {
    if (this.apiKey.startsWith("invalid")) {
      throw Object.assign(new Error("Could not resolve the authenticated merchant identity"), { code: 600104 });
    }
  }

  getPaymentPageRedirectUrl(order: TakbullOrderRequest): Promise<TakbullRedirectUrlResult> {
    this.checkKeys();
    const uniqId = crypto.randomUUID();
    const transactionInternalNumber = this.next();
    this.orders.set(uniqId, { ...order, transactionInternalNumber });
    this.transactions.set(transactionInternalNumber, {
      transactionId: transactionInternalNumber,
      amount: order.OrderTotalSum,
      transactionType: 10,
      currency: currencyOf(order.Currency),
      paymentMethod: order.PaymentMethodType ?? 3,
      numberOfPayments: order.NumberOfPayments ?? 1,
      cardToken: `mock-token-${uniqId.slice(0, 8)}`,
      cardTokenExpirationMonth: 12,
      cardTokenExpirationYear: 30,
      last4DigitsCardNumber: "4242",
      status: 1,
      statusCode: 0,
      isDocumentCreated: order.CreateDocument === true,
      ...(order.CreateDocument ? { invoiceUniqId: crypto.randomUUID(), documentNumber: 40000 + this.seq } : {}),
    });
    return Promise.resolve({
      uniqId,
      ...(order.PaymentMethodType === 21 && order.IsMobile ? { url: `bit://mock/${uniqId}` } : {}),
    });
  }

  validateNotification(uniqId: string): Promise<TakbullValidation> {
    const order = this.orders.get(uniqId);
    if (!order) return Promise.resolve({ internalCode: 1400101, internalDescription: "INVALID" });
    return Promise.resolve({ internalCode: 0, internalDescription: "OK", amount: order.OrderTotalSum, orderStatus: 3 });
  }

  getTransaction(transactionInternalNumber: string): Promise<TakbullTransaction> {
    const t = this.transactions.get(transactionInternalNumber);
    return Promise.resolve(t ?? { amount: 0, statusCode: 1, status: 6 });
  }

  /** The order a mock payment page created, for tests to build the IPN from. */
  transactionNumberFor(uniqId: string): string | undefined {
    return this.orders.get(uniqId)?.transactionInternalNumber;
  }

  /** The next ChargeToken answer (tests): defaults to a completed order. */
  nextTokenAnswer: Partial<TakbullChargeTokenResult> | Error | null = null;

  chargeToken(request: TakbullChargeTokenRequest): Promise<TakbullChargeTokenResult> {
    this.checkKeys();
    this.tokenCharges.push(request);
    const next = this.nextTokenAnswer;
    this.nextTokenAnswer = null;
    if (next instanceof Error) return Promise.reject(next);
    const orderId = 700000 + this.tokenCharges.length;
    const answer = { orderId, internalCode: 0, internalDescription: "OK", orderStatus: 3, ...(next ?? {}) };
    if (answer.internalCode === 0) {
      // Takbull's notice for this charge names the order by uniqId (tests: tokenOrders).
      const uniqId = crypto.randomUUID();
      const transactionInternalNumber = this.next();
      this.orders.set(uniqId, { ...(request as unknown as TakbullOrderRequest), transactionInternalNumber });
      this.transactions.set(transactionInternalNumber, {
        transactionId: transactionInternalNumber,
        amount: request.OrderTotalSum,
        transactionType: 10,
        currency: currencyOf(request.Currency),
        paymentMethod: 3,
        numberOfPayments: 1,
        status: 1,
        statusCode: 0,
        isDocumentCreated: request.CreateDocument === true,
        ...(request.CreateDocument ? { invoiceUniqId: crypto.randomUUID(), documentNumber: 40000 + this.seq } : {}),
      });
      this.tokenOrders.push({ orderId: answer.orderId as number | string, uniqId, transactionInternalNumber });
    }
    return Promise.resolve(answer);
  }

  getOrder(orderUniqId: string): Promise<TakbullOrder> {
    const order = this.orders.get(orderUniqId);
    if (!order) return Promise.resolve({});
    return Promise.resolve({
      uniqId: orderUniqId,
      orderStatus: 3,
      order_reference: order.order_reference,
      orderTotalSum: order.OrderTotalSum,
      transactions: [{ transactionId: order.transactionInternalNumber, amount: order.OrderTotalSum, status: 1 }],
    });
  }

  refund(request: TakbullRefundRequest): Promise<TakbullValidation> {
    this.checkKeys();
    this.refunds.push(request);
    return Promise.resolve({ internalCode: 0, internalDescription: "OK" });
  }

  createDocument(request: TakbullDocumentRequest): Promise<TakbullDocumentResult> {
    this.checkKeys();
    this.documents.push(request);
    const documentNumber = 50000 + this.documents.length;
    return Promise.resolve({
      documentNumber,
      documentVM: { id: documentNumber, documentNumber, documentType: request.documentType, uniqId: crypto.randomUUID() },
    });
  }

  getDocumentSettings(): Promise<TakbullDocumentSettings> {
    this.checkKeys();
    return Promise.resolve({ ...this.settings });
  }

  createAccount(request: TakbullCreateAccountRequest): Promise<TakbullCreateAccountResult> {
    this.checkKeys();
    if (this.accounts.some((a) => a.Email === request.Email)) {
      return Promise.resolve({ Success: false, ErrorCode: 600109, ErrorMessage: "Email already exists" });
    }
    this.accounts.push(request);
    const n = this.accounts.length;
    return Promise.resolve({
      Success: true,
      ErrorCode: request.PackageUniqId ? 0 : 1,
      ErrorMessage: "OK",
      MerchantId: `mock-mid-${n}`,
      AffiliationId: n,
      ApiKey: `mock-child-key-${n}`,
      ApiSecret: `mock-child-secret-${n}`,
    });
  }

  updateDocumentSettings(params: { settings: TakbullDocumentSettings }): Promise<TakbullDocumentSettings> {
    this.checkKeys();
    this.settings = { ...this.settings, ...params.settings };
    return Promise.resolve({ ...this.settings });
  }
}

/**
 * Dev / CI only (TAKBULL_MOCK): an account that confirms one known order, so the notice for a
 * payment created in an earlier request settles (the in-memory mock forgets between requests).
 */
export function mockTakbullApproving(order: { uniqId: string; amountMinor: number; currency: string; orderReference?: string }): MockTakbullApi {
  const api = new MockTakbullApi();
  api.orders.set(order.uniqId, {
    order_reference: order.orderReference ?? "mock",
    OrderTotalSum: minorToMajor(order.amountMinor),
    RedirectAddress: "",
    transactionInternalNumber: "mock",
  });
  const tx = {
    transactionId: "mock",
    amount: minorToMajor(order.amountMinor),
    transactionType: 10,
    currency: order.currency,
    paymentMethod: 3,
    cardToken: `mock-token-${order.uniqId.slice(0, 8)}`,
    cardTokenExpirationMonth: 12,
    cardTokenExpirationYear: 30,
    last4DigitsCardNumber: "4242",
    status: 1,
    statusCode: 0,
    isDocumentCreated: false,
  };
  api.getTransaction = () => Promise.resolve(tx);
  return api;
}
