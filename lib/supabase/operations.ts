import type { DemoRole } from "../demo-auth";
import type { DemoIssue, DemoIssueImage, IssueDepartment, IssuePriority, IssueStatus } from "../demo-issues";
import type { DemoNotification } from "../demo-notifications";
import { createClient } from "./client";

type TicketRow = {
  id: string;
  ticket_number: string | null;
  restaurant_id: string;
  department: IssueDepartment;
  category: string;
  title: string;
  description: string;
  priority: string;
  status: string;
  assignee_name: string | null;
  resolved_at: string | null;
  created_at: string;
  ticket_attachments?: TicketAttachmentRow[];
};

type RestaurantRow = { id: string; name: string };
type TicketAttachmentRow = {
  id: string;
  storage_path: string;
  file_name: string;
  mime_type: string | null;
};

const ATTACHMENT_BUCKET = "ticket-attachments";
const MAX_IMAGE_COUNT = 5;
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const statusFromDatabase: Record<string, IssueStatus> = {
  new: "New",
  assigned: "Assigned",
  in_progress: "In Progress",
  on_hold: "On Hold",
  resolved: "Resolved",
  closed: "Closed",
  reopened: "Reopened"
};
const statusToDatabase: Record<IssueStatus, string> = {
  "New": "new",
  "Assigned": "assigned",
  "In Progress": "in_progress",
  "On Hold": "on_hold",
  "Resolved": "resolved",
  "Closed": "closed",
  "Reopened": "reopened"
};
const priorityFromDatabase: Record<string, IssuePriority> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low"
};

function formatCreated(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

async function createSignedImageUrls(
  supabase: ReturnType<typeof createClient>,
  attachments: TicketAttachmentRow[]
): Promise<DemoIssueImage[]> {
  const signedUrls = await Promise.all(attachments.map(async attachment => {
    const { data, error } = await supabase.storage
      .from(ATTACHMENT_BUCKET)
      .createSignedUrl(attachment.storage_path, 60 * 60);
    if (error || !data?.signedUrl) {
      throw new Error(`Could not create a signed URL for ${attachment.file_name}.`);
    }
    return { name: attachment.file_name, url: data.signedUrl };
  }));
  return signedUrls;
}

async function mapTicket(
  supabase: ReturnType<typeof createClient>,
  row: TicketRow,
  locations: Map<string, string>,
  reporterEmail = "Manager"
): Promise<DemoIssue> {
  const priority = priorityFromDatabase[row.priority];
  const status = statusFromDatabase[row.status];
  if (!priority || !status) throw new Error(`Ticket ${row.id} has an unsupported priority or status.`);

  const images = await createSignedImageUrls(supabase, row.ticket_attachments ?? []);

  return {
    id: row.ticket_number ?? row.id,
    databaseId: row.id,
    title: row.title,
    description: row.description,
    location: locations.get(row.restaurant_id) ?? "Unknown outlet",
    department: row.department,
    category: row.category,
    priority,
    status,
    resolved_at: row.resolved_at,
    assignee: row.assignee_name ?? "Unassigned",
    age: "Open",
    created: formatCreated(row.created_at),
    reporterEmail,
    images
  };
}

export async function fetchSupabaseIssues(): Promise<DemoIssue[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("tickets")
    .select("id,ticket_number,restaurant_id,department,category,title,description,priority,status,assignee_name,resolved_at,created_at,ticket_attachments(id,storage_path,file_name,mime_type)")
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Could not load issues: ${error.message}`);

  const rows = (data ?? []) as TicketRow[];
  const restaurantIds = [...new Set(rows.map(row => row.restaurant_id))];
  const locations = new Map<string, string>();
  if (restaurantIds.length > 0) {
    const { data: restaurants, error: restaurantError } = await supabase
      .from("restaurants")
      .select("id,name")
      .in("id", restaurantIds);
    if (restaurantError) throw new Error(`Could not load issue locations: ${restaurantError.message}`);
    for (const restaurant of (restaurants ?? []) as RestaurantRow[]) locations.set(restaurant.id, restaurant.name);
  }

  return Promise.all(rows.map(row => mapTicket(supabase, row, locations)));
}

function validateIssueImages(images: File[]): void {
  if (images.length > MAX_IMAGE_COUNT) {
    throw new Error(`Select no more than ${MAX_IMAGE_COUNT} images.`);
  }
  for (const image of images) {
    if (!ALLOWED_IMAGE_TYPES.has(image.type)) {
      throw new Error(`${image.name} is not a supported image type. Use JPG, PNG, or WebP.`);
    }
    if (image.size > MAX_IMAGE_SIZE) {
      throw new Error(`${image.name} is larger than 5 MB.`);
    }
  }
}

async function uploadIssueImages(
  supabase: ReturnType<typeof createClient>,
  ticketId: string,
  userId: string,
  images: File[]
): Promise<DemoIssueImage[]> {
  const uploadedPaths: string[] = [];
  try {
    const uploads = await Promise.all(images.map(async image => {
      const safeName = image.name.replace(/[^a-zA-Z0-9_.-]/g, "_");
      const storagePath = `${ticketId}/${crypto.randomUUID()}-${safeName}`;
      const { error } = await supabase.storage
        .from(ATTACHMENT_BUCKET)
        .upload(storagePath, image, { contentType: image.type, upsert: false });
      if (error) throw new Error(`Could not upload ${image.name}: ${error.message}`);
      uploadedPaths.push(storagePath);
      return {
        storage_path: storagePath,
        file_name: image.name,
        mime_type: image.type
      };
    }));

    const signedImages = await Promise.all(uploads.map(async attachment => {
      const { data, error } = await supabase.storage
        .from(ATTACHMENT_BUCKET)
        .createSignedUrl(attachment.storage_path, 60 * 60);
      if (error || !data?.signedUrl) {
        throw new Error(`Could not prepare ${attachment.file_name}.`);
      }
      return { name: attachment.file_name, url: data.signedUrl };
    }));

    const attachmentRows = uploads.map(attachment => ({
      ticket_id: ticketId,
      uploaded_by: userId,
      ...attachment
    }));
    const { error } = await supabase.from("ticket_attachments").insert(attachmentRows);
    if (error) throw new Error(`Could not save image metadata: ${error.message}`);

    return signedImages;
  } catch (error) {
    if (uploadedPaths.length > 0) {
      const { error: cleanupError } = await supabase.storage
        .from(ATTACHMENT_BUCKET)
        .remove(uploadedPaths);
      if (cleanupError) {
        const originalMessage = error instanceof Error ? error.message : "Could not attach the images.";
        throw new Error(`${originalMessage} Cleanup also failed: ${cleanupError.message}`);
      }
    }
    throw error;
  }
}

export async function createSupabaseIssue(input: {
  userId: string;
  restaurantId: string;
  issue: Pick<DemoIssue, "title" | "description" | "department" | "category" | "priority">;
  location: string;
  images: File[];
}): Promise<{ issue: DemoIssue; attachmentError?: string }> {
  const supabase = createClient();
  validateIssueImages(input.images);
  const { data, error } = await supabase
    .from("tickets")
    .insert({
      reporter_id: input.userId,
      restaurant_id: input.restaurantId,
      department: input.issue.department,
      category: input.issue.category,
      title: input.issue.title,
      description: input.issue.description,
      priority: input.issue.priority.toLowerCase()
    })
    .select("id,ticket_number,restaurant_id,department,category,title,description,priority,status,assignee_name,resolved_at,created_at,ticket_attachments(id,storage_path,file_name,mime_type)")
    .single();

  if (error) throw new Error(`Could not submit issue: ${error.message}`);
  const ticketRow = data as TicketRow;
  const issue = await mapTicket(
    supabase,
    ticketRow,
    new Map([[input.restaurantId, input.location]])
  );
  if (input.images.length === 0) return { issue };

  try {
    const uploadedImages = await uploadIssueImages(
      supabase,
      ticketRow.id,
      input.userId,
      input.images
    );
    return { issue: { ...issue, images: uploadedImages } };
  } catch (attachmentError) {
    return {
      issue,
      attachmentError: attachmentError instanceof Error
        ? attachmentError.message
        : "The issue was created, but its images could not be attached."
    };
  }
}

export async function updateSupabaseIssue(issue: DemoIssue, updates: Partial<DemoIssue>): Promise<void> {
  if (!issue.databaseId) throw new Error("This issue is missing its database identifier.");
  const supabase = createClient();
  const update: Record<string, string | null> = {};
  if (updates.status !== undefined) update.status = statusToDatabase[updates.status];
  if (updates.assignee !== undefined) update.assignee_name = updates.assignee || null;
  if (Object.keys(update).length === 0) return;

  const { data, error } = await supabase
    .from("tickets")
    .update(update)
    .eq("id", issue.databaseId)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(`Could not update issue: ${error.message}`);
  if (!data) throw new Error("Issue update was not permitted or the ticket no longer exists.");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export async function fetchSupabaseNotifications(userId: string, role: Exclude<DemoRole, "restaurant_manager">, reader: string): Promise<DemoNotification[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("notifications")
    .select("id,ticket_id,title,body,read_at,created_at,metadata")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Could not load notifications: ${error.message}`);

  return (data ?? []).map(value => {
    const notification = value as {
      id: string;
      ticket_id: string | null;
      title: string;
      body: string;
      read_at: string | null;
      created_at: string;
      metadata: unknown;
    };
    const metadata = isRecord(notification.metadata) ? notification.metadata : {};
    const department = metadata.department === "Maintenance" ? "Maintenance" : "IT";
    const priority = metadata.priority === "Critical" || metadata.priority === "High" ||
      metadata.priority === "Low" ? metadata.priority : "Medium";
    return {
      id: notification.id,
      ticketId: typeof metadata.ticket_number === "string" ? metadata.ticket_number : notification.ticket_id ?? notification.id,
      title: typeof metadata.issue_title === "string" ? metadata.issue_title : notification.title,
      location: typeof metadata.location === "string" ? metadata.location : "",
      department,
      priority,
      createdAt: notification.created_at,
      recipients: [role],
      readBy: notification.read_at ? [reader] : []
    };
  });
}

export async function markSupabaseNotificationsRead(notificationIds: string[]): Promise<void> {
  if (notificationIds.length === 0) return;
  const supabase = createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .in("id", notificationIds);
  if (error) throw new Error(`Could not mark notifications as read: ${error.message}`);
}
