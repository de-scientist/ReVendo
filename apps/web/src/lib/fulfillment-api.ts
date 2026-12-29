import type {
  AdminFulfillmentDetail,
  AdminFulfillmentListResponse,
  BuyerFulfillmentResponse,
  CollectionCodeResponse,
  ConfigureFulfillmentInput,
  ConfirmReceiptInput,
  DispatchFulfillmentInput,
  MarkDeliveredInput,
  OutForDeliveryInput,
  PrepareFulfillmentInput,
  ReadyFulfillmentInput,
  ReportFulfillmentExceptionInput,
  ResolveFulfillmentExceptionInput,
  VendorFulfillmentResponse,
  VerifyCollectionInput,
} from '@revendo/contracts';
import { browserApi } from './browser-api';

// Buyer
export function fetchBuyerFulfillmentClient(
  orderId: string,
): Promise<BuyerFulfillmentResponse> {
  return browserApi<BuyerFulfillmentResponse>(
    `/orders/${encodeURIComponent(orderId)}/fulfillment`,
  );
}

export function configureBuyerFulfillmentClient(
  orderId: string,
  input: ConfigureFulfillmentInput,
): Promise<BuyerFulfillmentResponse> {
  return browserApi<BuyerFulfillmentResponse>(
    `/orders/${encodeURIComponent(orderId)}/fulfillment/configure`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function generateBuyerCollectionCodeClient(
  orderId: string,
): Promise<CollectionCodeResponse> {
  return browserApi<CollectionCodeResponse>(
    `/orders/${encodeURIComponent(orderId)}/fulfillment/collection-code`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
  );
}

export function confirmBuyerReceiptClient(
  orderId: string,
  input: ConfirmReceiptInput = {},
): Promise<BuyerFulfillmentResponse> {
  return browserApi<BuyerFulfillmentResponse>(
    `/orders/${encodeURIComponent(orderId)}/fulfillment/confirm-receipt`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function reportBuyerFulfillmentExceptionClient(
  orderId: string,
  input: ReportFulfillmentExceptionInput,
): Promise<BuyerFulfillmentResponse> {
  return browserApi<BuyerFulfillmentResponse>(
    `/orders/${encodeURIComponent(orderId)}/fulfillment/report-exception`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

// Vendor
export function fetchVendorFulfillmentClient(
  orderId: string,
): Promise<VendorFulfillmentResponse> {
  return browserApi<VendorFulfillmentResponse>(
    `/vendors/me/orders/${encodeURIComponent(orderId)}/fulfillment`,
  );
}

export function prepareVendorFulfillmentClient(
  orderId: string,
  input: PrepareFulfillmentInput = {},
): Promise<VendorFulfillmentResponse> {
  return browserApi<VendorFulfillmentResponse>(
    `/vendors/me/orders/${encodeURIComponent(orderId)}/fulfillment/prepare`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function markVendorReadyClient(
  orderId: string,
  input: ReadyFulfillmentInput = {},
): Promise<VendorFulfillmentResponse> {
  return browserApi<VendorFulfillmentResponse>(
    `/vendors/me/orders/${encodeURIComponent(orderId)}/fulfillment/ready`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function dispatchVendorDeliveryClient(
  orderId: string,
  input: DispatchFulfillmentInput,
): Promise<VendorFulfillmentResponse> {
  return browserApi<VendorFulfillmentResponse>(
    `/vendors/me/orders/${encodeURIComponent(orderId)}/fulfillment/dispatch`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function markVendorOutForDeliveryClient(
  orderId: string,
  input: OutForDeliveryInput = {},
): Promise<VendorFulfillmentResponse> {
  return browserApi<VendorFulfillmentResponse>(
    `/vendors/me/orders/${encodeURIComponent(orderId)}/fulfillment/out-for-delivery`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function markVendorDeliveredClient(
  orderId: string,
  input: MarkDeliveredInput,
): Promise<VendorFulfillmentResponse> {
  return browserApi<VendorFulfillmentResponse>(
    `/vendors/me/orders/${encodeURIComponent(orderId)}/fulfillment/delivered`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function verifyVendorCollectionClient(
  orderId: string,
  input: VerifyCollectionInput,
): Promise<VendorFulfillmentResponse> {
  return browserApi<VendorFulfillmentResponse>(
    `/vendors/me/orders/${encodeURIComponent(orderId)}/fulfillment/verify-collection`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function reportVendorFulfillmentExceptionClient(
  orderId: string,
  input: ReportFulfillmentExceptionInput,
): Promise<VendorFulfillmentResponse> {
  return browserApi<VendorFulfillmentResponse>(
    `/vendors/me/orders/${encodeURIComponent(orderId)}/fulfillment/report-exception`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

// Admin
export function listAdminFulfillmentsClient(params?: {
  page?: number;
  pageSize?: number;
  status?: string;
  method?: string;
  exceptionStatus?: string;
}): Promise<AdminFulfillmentListResponse> {
  const qs = new URLSearchParams();
  if (params?.page) qs.set('page', String(params.page));
  if (params?.pageSize) qs.set('pageSize', String(params.pageSize));
  if (params?.status) qs.set('status', params.status);
  if (params?.method) qs.set('method', params.method);
  if (params?.exceptionStatus) qs.set('exceptionStatus', params.exceptionStatus);
  const query = qs.toString();
  return browserApi<AdminFulfillmentListResponse>(
    `/admin/fulfillments${query ? `?${query}` : ''}`,
  );
}

export function getAdminFulfillmentDetailClient(
  fulfillmentId: string,
): Promise<AdminFulfillmentDetail> {
  return browserApi<AdminFulfillmentDetail>(
    `/admin/fulfillments/${encodeURIComponent(fulfillmentId)}`,
  );
}

export function resolveAdminFulfillmentExceptionClient(
  exceptionId: string,
  input: ResolveFulfillmentExceptionInput,
): Promise<AdminFulfillmentDetail> {
  return browserApi<AdminFulfillmentDetail>(
    `/admin/fulfillments/exceptions/${encodeURIComponent(exceptionId)}/resolve`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}
