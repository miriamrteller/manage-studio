export type Json = string | number | boolean | null | {
    [key: string]: Json | undefined;
} | Json[];
export type Database = {
    __InternalSupabase: {
        PostgrestVersion: "14.5";
    };
    graphql_public: {
        Tables: {
            [_ in never]: never;
        };
        Views: {
            [_ in never]: never;
        };
        Functions: {
            graphql: {
                Args: {
                    extensions?: Json;
                    operationName?: string;
                    query?: string;
                    variables?: Json;
                };
                Returns: Json;
            };
        };
        Enums: {
            [_ in never]: never;
        };
        CompositeTypes: {
            [_ in never]: never;
        };
    };
    public: {
        Tables: {
            account_members: {
                Row: {
                    account_id: string;
                    created_at: string;
                    id: string;
                    person_id: string;
                    role: string;
                    tenant_id: string;
                    user_profile_id: string | null;
                };
                Insert: {
                    account_id: string;
                    created_at?: string;
                    id?: string;
                    person_id: string;
                    role?: string;
                    tenant_id: string;
                    user_profile_id?: string | null;
                };
                Update: {
                    account_id?: string;
                    created_at?: string;
                    id?: string;
                    person_id?: string;
                    role?: string;
                    tenant_id?: string;
                    user_profile_id?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "account_members_account_id_fkey";
                        columns: ["account_id"];
                        isOneToOne: false;
                        referencedRelation: "accounts";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "account_members_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "account_members_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "account_members_user_profile_id_fkey";
                        columns: ["user_profile_id"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    }
                ];
            };
            accounts: {
                Row: {
                    created_at: string;
                    early_price_until: string | null;
                    id: string;
                    name: string | null;
                    person_id: string;
                    tenant_id: string;
                };
                Insert: {
                    created_at?: string;
                    early_price_until?: string | null;
                    id?: string;
                    name?: string | null;
                    person_id: string;
                    tenant_id: string;
                };
                Update: {
                    created_at?: string;
                    early_price_until?: string | null;
                    id?: string;
                    name?: string | null;
                    person_id?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "accounts_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "accounts_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            agent_links: {
                Row: {
                    created_at: string;
                    created_by: string | null;
                    id: string;
                    key_hash: string;
                    last_used_at: string | null;
                    name: string;
                    reads_count: number;
                    reads_day: string | null;
                    show_names: boolean;
                    switched_off_at: string | null;
                    tenant_id: string;
                };
                Insert: {
                    created_at?: string;
                    created_by?: string | null;
                    id?: string;
                    key_hash: string;
                    last_used_at?: string | null;
                    name: string;
                    reads_count?: number;
                    reads_day?: string | null;
                    show_names?: boolean;
                    switched_off_at?: string | null;
                    tenant_id: string;
                };
                Update: {
                    created_at?: string;
                    created_by?: string | null;
                    id?: string;
                    key_hash?: string;
                    last_used_at?: string | null;
                    name?: string;
                    reads_count?: number;
                    reads_day?: string | null;
                    show_names?: boolean;
                    switched_off_at?: string | null;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "agent_links_created_by_fkey";
                        columns: ["created_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "agent_links_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            attendance: {
                Row: {
                    attended: boolean;
                    created_at: string;
                    id: string;
                    marked_by: string | null;
                    offering_id: string | null;
                    person_id: string;
                    session_date: string | null;
                    session_id: string | null;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    attended?: boolean;
                    created_at?: string;
                    id?: string;
                    marked_by?: string | null;
                    offering_id?: string | null;
                    person_id: string;
                    session_date?: string | null;
                    session_id?: string | null;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    attended?: boolean;
                    created_at?: string;
                    id?: string;
                    marked_by?: string | null;
                    offering_id?: string | null;
                    person_id?: string;
                    session_date?: string | null;
                    session_id?: string | null;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "attendance_marked_by_fkey";
                        columns: ["marked_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "attendance_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "attendance_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "attendance_session_id_fkey";
                        columns: ["session_id"];
                        isOneToOne: false;
                        referencedRelation: "offering_sessions";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "attendance_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            audit_log: {
                Row: {
                    action: string;
                    actor_email: string | null;
                    actor_id: string | null;
                    after_state: Json | null;
                    before_state: Json | null;
                    created_at: string;
                    entity_id: string | null;
                    entity_type: string;
                    id: string;
                    ip_address: unknown;
                    tenant_id: string;
                    user_agent: string | null;
                };
                Insert: {
                    action: string;
                    actor_email?: string | null;
                    actor_id?: string | null;
                    after_state?: Json | null;
                    before_state?: Json | null;
                    created_at?: string;
                    entity_id?: string | null;
                    entity_type: string;
                    id?: string;
                    ip_address?: unknown;
                    tenant_id: string;
                    user_agent?: string | null;
                };
                Update: {
                    action?: string;
                    actor_email?: string | null;
                    actor_id?: string | null;
                    after_state?: Json | null;
                    before_state?: Json | null;
                    created_at?: string;
                    entity_id?: string | null;
                    entity_type?: string;
                    id?: string;
                    ip_address?: unknown;
                    tenant_id?: string;
                    user_agent?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "audit_log_actor_id_fkey";
                        columns: ["actor_id"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "audit_log_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            auto_emails: {
                Row: {
                    created_at: string;
                    created_by: string | null;
                    days: number;
                    direction: string;
                    enabled: boolean;
                    enabled_since: string;
                    event: string;
                    gift: Json | null;
                    id: string;
                    kind: string;
                    name: string;
                    offering_id: string | null;
                    starter: string | null;
                    tenant_id: string;
                    updated_at: string;
                    words: Json;
                };
                Insert: {
                    created_at?: string;
                    created_by?: string | null;
                    days?: number;
                    direction: string;
                    enabled?: boolean;
                    enabled_since?: string;
                    event: string;
                    gift?: Json | null;
                    id?: string;
                    kind?: string;
                    name?: string;
                    offering_id?: string | null;
                    starter?: string | null;
                    tenant_id: string;
                    updated_at?: string;
                    words?: Json;
                };
                Update: {
                    created_at?: string;
                    created_by?: string | null;
                    days?: number;
                    direction?: string;
                    enabled?: boolean;
                    enabled_since?: string;
                    event?: string;
                    gift?: Json | null;
                    id?: string;
                    kind?: string;
                    name?: string;
                    offering_id?: string | null;
                    starter?: string | null;
                    tenant_id?: string;
                    updated_at?: string;
                    words?: Json;
                };
                Relationships: [
                    {
                        foreignKeyName: "auto_emails_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "auto_emails_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            automatic_email_log: {
                Row: {
                    attempts: number;
                    created_at: string;
                    email_key: string;
                    engagement_id: string | null;
                    external_msg_id: string | null;
                    failure_reason: string | null;
                    id: string;
                    quote_id: string | null;
                    recipient_email: string;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    attempts?: number;
                    created_at?: string;
                    email_key: string;
                    engagement_id?: string | null;
                    external_msg_id?: string | null;
                    failure_reason?: string | null;
                    id?: string;
                    quote_id?: string | null;
                    recipient_email: string;
                    status?: string;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    attempts?: number;
                    created_at?: string;
                    email_key?: string;
                    engagement_id?: string | null;
                    external_msg_id?: string | null;
                    failure_reason?: string | null;
                    id?: string;
                    quote_id?: string | null;
                    recipient_email?: string;
                    status?: string;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "automatic_email_log_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "automatic_email_log_quote_id_fkey";
                        columns: ["quote_id"];
                        isOneToOne: false;
                        referencedRelation: "quotes";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "automatic_email_log_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            billing_accounts: {
                Row: {
                    account_id: string | null;
                    business_name: string | null;
                    business_tax_id: string | null;
                    created_at: string;
                    id: string;
                    person_id: string | null;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    account_id?: string | null;
                    business_name?: string | null;
                    business_tax_id?: string | null;
                    created_at?: string;
                    id?: string;
                    person_id?: string | null;
                    status?: string;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    account_id?: string | null;
                    business_name?: string | null;
                    business_tax_id?: string | null;
                    created_at?: string;
                    id?: string;
                    person_id?: string | null;
                    status?: string;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "billing_accounts_account_id_fkey";
                        columns: ["account_id"];
                        isOneToOne: false;
                        referencedRelation: "accounts";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "billing_accounts_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "billing_accounts_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            billing_month_adjustments: {
                Row: {
                    amount_minor: number;
                    billing_schedule_id: string;
                    created_at: string;
                    created_by: string | null;
                    id: string;
                    kind: string;
                    note: string;
                    period: string;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    amount_minor: number;
                    billing_schedule_id: string;
                    created_at?: string;
                    created_by?: string | null;
                    id?: string;
                    kind?: string;
                    note: string;
                    period: string;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    amount_minor?: number;
                    billing_schedule_id?: string;
                    created_at?: string;
                    created_by?: string | null;
                    id?: string;
                    kind?: string;
                    note?: string;
                    period?: string;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "billing_month_adjustments_billing_schedule_id_fkey";
                        columns: ["billing_schedule_id"];
                        isOneToOne: false;
                        referencedRelation: "billing_schedules";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "billing_month_adjustments_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            billing_schedules: {
                Row: {
                    amount_minor: number | null;
                    amount_note: string | null;
                    attempt_count: number;
                    billing_account_id: string | null;
                    created_at: string;
                    engagement_id: string;
                    first_failed_at: string | null;
                    id: string;
                    last_attempt_at: string | null;
                    last_error: string | null;
                    last_period: string | null;
                    next_attempt_at: string | null;
                    next_billing_date: string;
                    payment_method_token_id: string | null;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    amount_minor?: number | null;
                    amount_note?: string | null;
                    attempt_count?: number;
                    billing_account_id?: string | null;
                    created_at?: string;
                    engagement_id: string;
                    first_failed_at?: string | null;
                    id?: string;
                    last_attempt_at?: string | null;
                    last_error?: string | null;
                    last_period?: string | null;
                    next_attempt_at?: string | null;
                    next_billing_date: string;
                    payment_method_token_id?: string | null;
                    status?: string;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    amount_minor?: number | null;
                    amount_note?: string | null;
                    attempt_count?: number;
                    billing_account_id?: string | null;
                    created_at?: string;
                    engagement_id?: string;
                    first_failed_at?: string | null;
                    id?: string;
                    last_attempt_at?: string | null;
                    last_error?: string | null;
                    last_period?: string | null;
                    next_attempt_at?: string | null;
                    next_billing_date?: string;
                    payment_method_token_id?: string | null;
                    status?: string;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "billing_schedules_billing_account_id_fkey";
                        columns: ["billing_account_id"];
                        isOneToOne: false;
                        referencedRelation: "billing_accounts";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "billing_schedules_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: true;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "billing_schedules_payment_method_token_id_fkey";
                        columns: ["payment_method_token_id"];
                        isOneToOne: false;
                        referencedRelation: "payment_method_tokens";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "billing_schedules_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            blog_posts: {
                Row: {
                    author_name: string | null;
                    category: string | null;
                    content: string;
                    content_html: string;
                    cover_image_alt: string | null;
                    cover_image_url: string | null;
                    created_at: string;
                    excerpt: string;
                    faq: Json;
                    id: string;
                    meta_description: string | null;
                    meta_title: string | null;
                    published_at: string;
                    reading_minutes: number;
                    slug: string;
                    status: string;
                    tags: string[];
                    target_keyword: string | null;
                    title: string;
                    updated_at: string;
                };
                Insert: {
                    author_name?: string | null;
                    category?: string | null;
                    content?: string;
                    content_html?: string;
                    cover_image_alt?: string | null;
                    cover_image_url?: string | null;
                    created_at?: string;
                    excerpt?: string;
                    faq?: Json;
                    id?: string;
                    meta_description?: string | null;
                    meta_title?: string | null;
                    published_at?: string;
                    reading_minutes?: number;
                    slug: string;
                    status?: string;
                    tags?: string[];
                    target_keyword?: string | null;
                    title: string;
                    updated_at?: string;
                };
                Update: {
                    author_name?: string | null;
                    category?: string | null;
                    content?: string;
                    content_html?: string;
                    cover_image_alt?: string | null;
                    cover_image_url?: string | null;
                    created_at?: string;
                    excerpt?: string;
                    faq?: Json;
                    id?: string;
                    meta_description?: string | null;
                    meta_title?: string | null;
                    published_at?: string;
                    reading_minutes?: number;
                    slug?: string;
                    status?: string;
                    tags?: string[];
                    target_keyword?: string | null;
                    title?: string;
                    updated_at?: string;
                };
                Relationships: [];
            };
            categories: {
                Row: {
                    created_at: string;
                    id: string;
                    name: string;
                    sort_order: number;
                    tenant_id: string;
                };
                Insert: {
                    created_at?: string;
                    id?: string;
                    name: string;
                    sort_order?: number;
                    tenant_id: string;
                };
                Update: {
                    created_at?: string;
                    id?: string;
                    name?: string;
                    sort_order?: number;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "categories_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            class_card_type_offerings: {
                Row: {
                    card_type_id: string;
                    offering_id: string;
                    tenant_id: string;
                };
                Insert: {
                    card_type_id: string;
                    offering_id: string;
                    tenant_id: string;
                };
                Update: {
                    card_type_id?: string;
                    offering_id?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "class_card_type_offerings_card_type_id_fkey";
                        columns: ["card_type_id"];
                        isOneToOne: false;
                        referencedRelation: "class_card_types";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "class_card_type_offerings_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "class_card_type_offerings_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            class_card_types: {
                Row: {
                    class_count: number;
                    created_at: string;
                    currency: string;
                    ends_on: string | null;
                    id: string;
                    is_active: boolean;
                    name: string;
                    price_minor: number;
                    shareable: boolean;
                    tenant_id: string;
                    updated_at: string;
                    valid_months: number | null;
                };
                Insert: {
                    class_count: number;
                    created_at?: string;
                    currency?: string;
                    ends_on?: string | null;
                    id?: string;
                    is_active?: boolean;
                    name: string;
                    price_minor: number;
                    shareable?: boolean;
                    tenant_id: string;
                    updated_at?: string;
                    valid_months?: number | null;
                };
                Update: {
                    class_count?: number;
                    created_at?: string;
                    currency?: string;
                    ends_on?: string | null;
                    id?: string;
                    is_active?: boolean;
                    name?: string;
                    price_minor?: number;
                    shareable?: boolean;
                    tenant_id?: string;
                    updated_at?: string;
                    valid_months?: number | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "class_card_types_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            class_card_visits: {
                Row: {
                    card_id: string;
                    created_at: string;
                    created_by: string | null;
                    id: string;
                    offering_id: string;
                    person_id: string;
                    session_date: string;
                    starts_at: string;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                    walk_in: boolean;
                };
                Insert: {
                    card_id: string;
                    created_at?: string;
                    created_by?: string | null;
                    id?: string;
                    offering_id: string;
                    person_id: string;
                    session_date: string;
                    starts_at: string;
                    status: string;
                    tenant_id: string;
                    updated_at?: string;
                    walk_in?: boolean;
                };
                Update: {
                    card_id?: string;
                    created_at?: string;
                    created_by?: string | null;
                    id?: string;
                    offering_id?: string;
                    person_id?: string;
                    session_date?: string;
                    starts_at?: string;
                    status?: string;
                    tenant_id?: string;
                    updated_at?: string;
                    walk_in?: boolean;
                };
                Relationships: [
                    {
                        foreignKeyName: "class_card_visits_card_id_fkey";
                        columns: ["card_id"];
                        isOneToOne: false;
                        referencedRelation: "class_cards";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "class_card_visits_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "class_card_visits_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "class_card_visits_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            class_cards: {
                Row: {
                    account_id: string | null;
                    card_type_id: string;
                    class_count: number;
                    created_at: string;
                    created_by: string | null;
                    currency: string;
                    extended_at: string | null;
                    extension_requested_at: string | null;
                    id: string;
                    name: string;
                    payment_id: string | null;
                    person_id: string;
                    price_minor: number;
                    starts_on: string | null;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                    valid_until: string | null;
                };
                Insert: {
                    account_id?: string | null;
                    card_type_id: string;
                    class_count: number;
                    created_at?: string;
                    created_by?: string | null;
                    currency: string;
                    extended_at?: string | null;
                    extension_requested_at?: string | null;
                    id?: string;
                    name: string;
                    payment_id?: string | null;
                    person_id: string;
                    price_minor: number;
                    starts_on?: string | null;
                    status?: string;
                    tenant_id: string;
                    updated_at?: string;
                    valid_until?: string | null;
                };
                Update: {
                    account_id?: string | null;
                    card_type_id?: string;
                    class_count?: number;
                    created_at?: string;
                    created_by?: string | null;
                    currency?: string;
                    extended_at?: string | null;
                    extension_requested_at?: string | null;
                    id?: string;
                    name?: string;
                    payment_id?: string | null;
                    person_id?: string;
                    price_minor?: number;
                    starts_on?: string | null;
                    status?: string;
                    tenant_id?: string;
                    updated_at?: string;
                    valid_until?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "class_cards_account_id_fkey";
                        columns: ["account_id"];
                        isOneToOne: false;
                        referencedRelation: "accounts";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "class_cards_card_type_id_fkey";
                        columns: ["card_type_id"];
                        isOneToOne: false;
                        referencedRelation: "class_card_types";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "class_cards_payment_id_fkey";
                        columns: ["payment_id"];
                        isOneToOne: false;
                        referencedRelation: "payments";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "class_cards_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "class_cards_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            class_cash_notes: {
                Row: {
                    amount_minor: number | null;
                    created_at: string;
                    currency: string;
                    id: string;
                    note: string | null;
                    offering_id: string;
                    payment_id: string | null;
                    person_id: string;
                    recorded_by: string | null;
                    resolved_at: string | null;
                    resolved_by: string | null;
                    session_date: string;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    amount_minor?: number | null;
                    created_at?: string;
                    currency?: string;
                    id?: string;
                    note?: string | null;
                    offering_id: string;
                    payment_id?: string | null;
                    person_id: string;
                    recorded_by?: string | null;
                    resolved_at?: string | null;
                    resolved_by?: string | null;
                    session_date: string;
                    status?: string;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    amount_minor?: number | null;
                    created_at?: string;
                    currency?: string;
                    id?: string;
                    note?: string | null;
                    offering_id?: string;
                    payment_id?: string | null;
                    person_id?: string;
                    recorded_by?: string | null;
                    resolved_at?: string | null;
                    resolved_by?: string | null;
                    session_date?: string;
                    status?: string;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "class_cash_notes_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "class_cash_notes_payment_id_fkey";
                        columns: ["payment_id"];
                        isOneToOne: false;
                        referencedRelation: "payments";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "class_cash_notes_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "class_cash_notes_recorded_by_fkey";
                        columns: ["recorded_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "class_cash_notes_resolved_by_fkey";
                        columns: ["resolved_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "class_cash_notes_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            class_discount_clients: {
                Row: {
                    created_at: string;
                    email: string;
                    id: string;
                    note: string | null;
                    tenant_id: string;
                    unit: string;
                    updated_at: string;
                    updated_by: string | null;
                    value: number;
                };
                Insert: {
                    created_at?: string;
                    email: string;
                    id?: string;
                    note?: string | null;
                    tenant_id: string;
                    unit?: string;
                    updated_at?: string;
                    updated_by?: string | null;
                    value: number;
                };
                Update: {
                    created_at?: string;
                    email?: string;
                    id?: string;
                    note?: string | null;
                    tenant_id?: string;
                    unit?: string;
                    updated_at?: string;
                    updated_by?: string | null;
                    value?: number;
                };
                Relationships: [
                    {
                        foreignKeyName: "class_discount_clients_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            class_discount_coupons: {
                Row: {
                    active: boolean;
                    applies_to: string;
                    code: string;
                    created_at: string;
                    id: string;
                    max_uses: number | null;
                    note: string | null;
                    only_email: string | null;
                    tenant_id: string;
                    unit: string;
                    updated_at: string;
                    updated_by: string | null;
                    valid_until: string | null;
                    value: number;
                };
                Insert: {
                    active?: boolean;
                    applies_to?: string;
                    code: string;
                    created_at?: string;
                    id?: string;
                    max_uses?: number | null;
                    note?: string | null;
                    only_email?: string | null;
                    tenant_id: string;
                    unit?: string;
                    updated_at?: string;
                    updated_by?: string | null;
                    valid_until?: string | null;
                    value: number;
                };
                Update: {
                    active?: boolean;
                    applies_to?: string;
                    code?: string;
                    created_at?: string;
                    id?: string;
                    max_uses?: number | null;
                    note?: string | null;
                    only_email?: string | null;
                    tenant_id?: string;
                    unit?: string;
                    updated_at?: string;
                    updated_by?: string | null;
                    valid_until?: string | null;
                    value?: number;
                };
                Relationships: [
                    {
                        foreignKeyName: "class_discount_coupons_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            class_discount_settings: {
                Row: {
                    combine_mode: string;
                    created_at: string;
                    early_bird_days_before: number;
                    early_bird_enabled: boolean;
                    early_bird_unit: string;
                    early_bird_value: number;
                    extra_class_enabled: boolean;
                    extra_class_unit: string;
                    extra_class_value: number;
                    max_total_percent: number;
                    sibling_enabled: boolean;
                    sibling_more_value: number;
                    sibling_unit: string;
                    sibling_value: number;
                    tenant_id: string;
                    updated_at: string;
                    updated_by: string | null;
                };
                Insert: {
                    combine_mode?: string;
                    created_at?: string;
                    early_bird_days_before?: number;
                    early_bird_enabled?: boolean;
                    early_bird_unit?: string;
                    early_bird_value?: number;
                    extra_class_enabled?: boolean;
                    extra_class_unit?: string;
                    extra_class_value?: number;
                    max_total_percent?: number;
                    sibling_enabled?: boolean;
                    sibling_more_value?: number;
                    sibling_unit?: string;
                    sibling_value?: number;
                    tenant_id: string;
                    updated_at?: string;
                    updated_by?: string | null;
                };
                Update: {
                    combine_mode?: string;
                    created_at?: string;
                    early_bird_days_before?: number;
                    early_bird_enabled?: boolean;
                    early_bird_unit?: string;
                    early_bird_value?: number;
                    extra_class_enabled?: boolean;
                    extra_class_unit?: string;
                    extra_class_value?: number;
                    max_total_percent?: number;
                    sibling_enabled?: boolean;
                    sibling_more_value?: number;
                    sibling_unit?: string;
                    sibling_value?: number;
                    tenant_id?: string;
                    updated_at?: string;
                    updated_by?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "class_discount_settings_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            client_import_batches: {
                Row: {
                    clients_count: number;
                    created_at: string;
                    created_by: string;
                    file_name: string;
                    id: string;
                    mapping: Json;
                    sheet_name: string | null;
                    shoots_count: number;
                    skipped_count: number;
                    students_count: number;
                    tenant_id: string;
                    undone_at: string | null;
                };
                Insert: {
                    clients_count?: number;
                    created_at?: string;
                    created_by: string;
                    file_name: string;
                    id?: string;
                    mapping?: Json;
                    sheet_name?: string | null;
                    shoots_count?: number;
                    skipped_count?: number;
                    students_count?: number;
                    tenant_id: string;
                    undone_at?: string | null;
                };
                Update: {
                    clients_count?: number;
                    created_at?: string;
                    created_by?: string;
                    file_name?: string;
                    id?: string;
                    mapping?: Json;
                    sheet_name?: string | null;
                    shoots_count?: number;
                    skipped_count?: number;
                    students_count?: number;
                    tenant_id?: string;
                    undone_at?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "client_import_batches_created_by_fkey";
                        columns: ["created_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_import_batches_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            client_import_joins: {
                Row: {
                    batch_id: string;
                    created_at: string;
                    how: string;
                    id: string;
                    person_id: string;
                    row_details: Json;
                    row_key: string | null;
                    tenant_id: string;
                };
                Insert: {
                    batch_id: string;
                    created_at?: string;
                    how: string;
                    id?: string;
                    person_id: string;
                    row_details: Json;
                    row_key?: string | null;
                    tenant_id: string;
                };
                Update: {
                    batch_id?: string;
                    created_at?: string;
                    how?: string;
                    id?: string;
                    person_id?: string;
                    row_details?: Json;
                    row_key?: string | null;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "client_import_joins_batch_id_fkey";
                        columns: ["batch_id"];
                        isOneToOne: false;
                        referencedRelation: "client_import_batches";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_import_joins_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_import_joins_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            client_import_people: {
                Row: {
                    batch_id: string;
                    created_at: string;
                    person_id: string;
                    tenant_id: string;
                };
                Insert: {
                    batch_id: string;
                    created_at?: string;
                    person_id: string;
                    tenant_id: string;
                };
                Update: {
                    batch_id?: string;
                    created_at?: string;
                    person_id?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "client_import_people_batch_id_fkey";
                        columns: ["batch_id"];
                        isOneToOne: false;
                        referencedRelation: "client_import_batches";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_import_people_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: true;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_import_people_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            client_import_shoots: {
                Row: {
                    batch_id: string;
                    created_at: string;
                    engagement_id: string;
                    join_id: string | null;
                    tenant_id: string;
                };
                Insert: {
                    batch_id: string;
                    created_at?: string;
                    engagement_id: string;
                    join_id?: string | null;
                    tenant_id: string;
                };
                Update: {
                    batch_id?: string;
                    created_at?: string;
                    engagement_id?: string;
                    join_id?: string | null;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "client_import_shoots_batch_id_fkey";
                        columns: ["batch_id"];
                        isOneToOne: false;
                        referencedRelation: "client_import_batches";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_import_shoots_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: true;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_import_shoots_join_id_fkey";
                        columns: ["join_id"];
                        isOneToOne: false;
                        referencedRelation: "client_import_joins";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_import_shoots_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            client_known_names: {
                Row: {
                    created_at: string;
                    name_key: string;
                    person_id: string;
                    tenant_id: string;
                };
                Insert: {
                    created_at?: string;
                    name_key: string;
                    person_id: string;
                    tenant_id: string;
                };
                Update: {
                    created_at?: string;
                    name_key?: string;
                    person_id?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "client_known_names_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_known_names_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            client_own_value_differences: {
                Row: {
                    batch_id: string | null;
                    column_id: string;
                    created_at: string;
                    id: string;
                    person_id: string;
                    tenant_id: string;
                    value: string;
                };
                Insert: {
                    batch_id?: string | null;
                    column_id: string;
                    created_at?: string;
                    id?: string;
                    person_id: string;
                    tenant_id: string;
                    value: string;
                };
                Update: {
                    batch_id?: string | null;
                    column_id?: string;
                    created_at?: string;
                    id?: string;
                    person_id?: string;
                    tenant_id?: string;
                    value?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "client_own_value_differences_batch_id_fkey";
                        columns: ["batch_id"];
                        isOneToOne: false;
                        referencedRelation: "client_import_batches";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_own_value_differences_column_id_fkey";
                        columns: ["column_id"];
                        isOneToOne: false;
                        referencedRelation: "own_columns";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_own_value_differences_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_own_value_differences_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            client_own_values: {
                Row: {
                    batch_id: string | null;
                    column_id: string;
                    person_id: string;
                    tenant_id: string;
                    updated_at: string;
                    value: string;
                };
                Insert: {
                    batch_id?: string | null;
                    column_id: string;
                    person_id: string;
                    tenant_id: string;
                    updated_at?: string;
                    value: string;
                };
                Update: {
                    batch_id?: string | null;
                    column_id?: string;
                    person_id?: string;
                    tenant_id?: string;
                    updated_at?: string;
                    value?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "client_own_values_batch_id_fkey";
                        columns: ["batch_id"];
                        isOneToOne: false;
                        referencedRelation: "client_import_batches";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_own_values_column_id_fkey";
                        columns: ["column_id"];
                        isOneToOne: false;
                        referencedRelation: "own_columns";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_own_values_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_own_values_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            client_payment_proofs: {
                Row: {
                    created_at: string;
                    engagement_id: string | null;
                    id: string;
                    pay_method: string | null;
                    payment_request_id: string | null;
                    proof_from_other_address: boolean;
                    proof_path: string | null;
                    proof_reminded_at: string | null;
                    proof_reminders_sent: number;
                    proof_requested: boolean;
                    proof_sent_at: string | null;
                    proof_source: string;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    created_at?: string;
                    engagement_id?: string | null;
                    id?: string;
                    pay_method?: string | null;
                    payment_request_id?: string | null;
                    proof_from_other_address?: boolean;
                    proof_path?: string | null;
                    proof_reminded_at?: string | null;
                    proof_reminders_sent?: number;
                    proof_requested?: boolean;
                    proof_sent_at?: string | null;
                    proof_source?: string;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    created_at?: string;
                    engagement_id?: string | null;
                    id?: string;
                    pay_method?: string | null;
                    payment_request_id?: string | null;
                    proof_from_other_address?: boolean;
                    proof_path?: string | null;
                    proof_reminded_at?: string | null;
                    proof_reminders_sent?: number;
                    proof_requested?: boolean;
                    proof_sent_at?: string | null;
                    proof_source?: string;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "client_payment_proofs_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_payment_proofs_payment_request_id_fkey";
                        columns: ["payment_request_id"];
                        isOneToOne: false;
                        referencedRelation: "job_payment_requests";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_payment_proofs_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            client_receipt_details: {
                Row: {
                    address: string | null;
                    person_id: string;
                    phone: string | null;
                    tax_number: string | null;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    address?: string | null;
                    person_id: string;
                    phone?: string | null;
                    tax_number?: string | null;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    address?: string | null;
                    person_id?: string;
                    phone?: string | null;
                    tax_number?: string | null;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "client_receipt_details_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: true;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_receipt_details_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            client_sign_in_links: {
                Row: {
                    created_at: string;
                    engagement_id: string | null;
                    expires_at: string;
                    id: string;
                    last_used_at: string | null;
                    tenant_id: string;
                    token_hash: string;
                    user_profile_id: string;
                };
                Insert: {
                    created_at?: string;
                    engagement_id?: string | null;
                    expires_at: string;
                    id?: string;
                    last_used_at?: string | null;
                    tenant_id: string;
                    token_hash: string;
                    user_profile_id: string;
                };
                Update: {
                    created_at?: string;
                    engagement_id?: string | null;
                    expires_at?: string;
                    id?: string;
                    last_used_at?: string | null;
                    tenant_id?: string;
                    token_hash?: string;
                    user_profile_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "client_sign_in_links_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_sign_in_links_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "client_sign_in_links_user_profile_id_fkey";
                        columns: ["user_profile_id"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    }
                ];
            };
            client_sources: {
                Row: {
                    channel: string | null;
                    created_at: string;
                    hidden: boolean;
                    id: string;
                    name: string | null;
                    tenant_id: string;
                };
                Insert: {
                    channel?: string | null;
                    created_at?: string;
                    hidden?: boolean;
                    id?: string;
                    name?: string | null;
                    tenant_id: string;
                };
                Update: {
                    channel?: string | null;
                    created_at?: string;
                    hidden?: boolean;
                    id?: string;
                    name?: string | null;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "client_sources_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            consent_records: {
                Row: {
                    created_at: string;
                    engagement_id: string | null;
                    granted: boolean;
                    id: string;
                    ip_address: unknown;
                    kind: string;
                    lead_id: string | null;
                    person_id: string | null;
                    recorded_by: string | null;
                    source: string;
                    tenant_id: string;
                    user_agent: string | null;
                    wording: string | null;
                    wording_version: string | null;
                };
                Insert: {
                    created_at?: string;
                    engagement_id?: string | null;
                    granted: boolean;
                    id?: string;
                    ip_address?: unknown;
                    kind: string;
                    lead_id?: string | null;
                    person_id?: string | null;
                    recorded_by?: string | null;
                    source: string;
                    tenant_id: string;
                    user_agent?: string | null;
                    wording?: string | null;
                    wording_version?: string | null;
                };
                Update: {
                    created_at?: string;
                    engagement_id?: string | null;
                    granted?: boolean;
                    id?: string;
                    ip_address?: unknown;
                    kind?: string;
                    lead_id?: string | null;
                    person_id?: string | null;
                    recorded_by?: string | null;
                    source?: string;
                    tenant_id?: string;
                    user_agent?: string | null;
                    wording?: string | null;
                    wording_version?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "consent_records_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "consent_records_lead_id_fkey";
                        columns: ["lead_id"];
                        isOneToOne: false;
                        referencedRelation: "leads";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "consent_records_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "consent_records_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            consent_templates: {
                Row: {
                    audience: string | null;
                    content: string;
                    created_at: string;
                    id: string;
                    language: string | null;
                    lawyer_reviewed_at: string | null;
                    lawyer_reviewed_by: string | null;
                    name: string;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                    version: number;
                    version_hash: string;
                };
                Insert: {
                    audience?: string | null;
                    content: string;
                    created_at?: string;
                    id?: string;
                    language?: string | null;
                    lawyer_reviewed_at?: string | null;
                    lawyer_reviewed_by?: string | null;
                    name: string;
                    status?: string;
                    tenant_id: string;
                    updated_at?: string;
                    version?: number;
                    version_hash: string;
                };
                Update: {
                    audience?: string | null;
                    content?: string;
                    created_at?: string;
                    id?: string;
                    language?: string | null;
                    lawyer_reviewed_at?: string | null;
                    lawyer_reviewed_by?: string | null;
                    name?: string;
                    status?: string;
                    tenant_id?: string;
                    updated_at?: string;
                    version?: number;
                    version_hash?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "consent_templates_lawyer_reviewed_by_fkey";
                        columns: ["lawyer_reviewed_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "consent_templates_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            contact_preferences: {
                Row: {
                    account_member_id: string | null;
                    created_at: string;
                    email_opted_in: boolean;
                    id: string;
                    language: string;
                    notify_announcements: boolean;
                    notify_offering_cancellation: boolean;
                    notify_payment_due: boolean;
                    notify_schedule_change: boolean;
                    notify_waitlist: boolean;
                    person_id: string | null;
                    preferred_channel: string;
                    tenant_id: string;
                    updated_at: string;
                    voice_number: string | null;
                    voice_opted_in: boolean;
                    whatsapp_number: string | null;
                    whatsapp_opted_in: boolean;
                    whatsapp_verified: boolean;
                };
                Insert: {
                    account_member_id?: string | null;
                    created_at?: string;
                    email_opted_in?: boolean;
                    id?: string;
                    language?: string;
                    notify_announcements?: boolean;
                    notify_offering_cancellation?: boolean;
                    notify_payment_due?: boolean;
                    notify_schedule_change?: boolean;
                    notify_waitlist?: boolean;
                    person_id?: string | null;
                    preferred_channel?: string;
                    tenant_id: string;
                    updated_at?: string;
                    voice_number?: string | null;
                    voice_opted_in?: boolean;
                    whatsapp_number?: string | null;
                    whatsapp_opted_in?: boolean;
                    whatsapp_verified?: boolean;
                };
                Update: {
                    account_member_id?: string | null;
                    created_at?: string;
                    email_opted_in?: boolean;
                    id?: string;
                    language?: string;
                    notify_announcements?: boolean;
                    notify_offering_cancellation?: boolean;
                    notify_payment_due?: boolean;
                    notify_schedule_change?: boolean;
                    notify_waitlist?: boolean;
                    person_id?: string | null;
                    preferred_channel?: string;
                    tenant_id?: string;
                    updated_at?: string;
                    voice_number?: string | null;
                    voice_opted_in?: boolean;
                    whatsapp_number?: string | null;
                    whatsapp_opted_in?: boolean;
                    whatsapp_verified?: boolean;
                };
                Relationships: [
                    {
                        foreignKeyName: "contact_preferences_account_member_id_fkey";
                        columns: ["account_member_id"];
                        isOneToOne: false;
                        referencedRelation: "account_members";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "contact_preferences_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "contact_preferences_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            custom_domain_rollout: {
                Row: {
                    created_at: string;
                    enabled_by: string | null;
                    note: string | null;
                    tenant_id: string;
                };
                Insert: {
                    created_at?: string;
                    enabled_by?: string | null;
                    note?: string | null;
                    tenant_id: string;
                };
                Update: {
                    created_at?: string;
                    enabled_by?: string | null;
                    note?: string | null;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "custom_domain_rollout_enabled_by_fkey";
                        columns: ["enabled_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "custom_domain_rollout_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            document_queue: {
                Row: {
                    attempts: number;
                    created_at: string;
                    document_kind: string;
                    id: string;
                    last_error: string | null;
                    payment_id: string;
                    processing_started_at: string | null;
                    sale_document_kind: string | null;
                    scheduled_for: string;
                    status: string;
                    succeeded_at: string | null;
                    tenant_id: string;
                };
                Insert: {
                    attempts?: number;
                    created_at?: string;
                    document_kind: string;
                    id?: string;
                    last_error?: string | null;
                    payment_id: string;
                    processing_started_at?: string | null;
                    sale_document_kind?: string | null;
                    scheduled_for?: string;
                    status?: string;
                    succeeded_at?: string | null;
                    tenant_id: string;
                };
                Update: {
                    attempts?: number;
                    created_at?: string;
                    document_kind?: string;
                    id?: string;
                    last_error?: string | null;
                    payment_id?: string;
                    processing_started_at?: string | null;
                    sale_document_kind?: string | null;
                    scheduled_for?: string;
                    status?: string;
                    succeeded_at?: string | null;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "document_queue_payment_id_fkey";
                        columns: ["payment_id"];
                        isOneToOne: false;
                        referencedRelation: "payments";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "document_queue_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            email_reply_addresses: {
                Row: {
                    created_at: string;
                    engagement_id: string | null;
                    payment_request_id: string | null;
                    tenant_id: string;
                    token: string;
                };
                Insert: {
                    created_at?: string;
                    engagement_id?: string | null;
                    payment_request_id?: string | null;
                    tenant_id: string;
                    token: string;
                };
                Update: {
                    created_at?: string;
                    engagement_id?: string | null;
                    payment_request_id?: string | null;
                    tenant_id?: string;
                    token?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "email_reply_addresses_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "email_reply_addresses_payment_request_id_fkey";
                        columns: ["payment_request_id"];
                        isOneToOne: false;
                        referencedRelation: "job_payment_requests";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "email_reply_addresses_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            email_reply_relays: {
                Row: {
                    attempts: number;
                    created_at: string;
                    id: string;
                    message_id: string;
                    payload: Json;
                    tenant_id: string;
                };
                Insert: {
                    attempts?: number;
                    created_at?: string;
                    id?: string;
                    message_id: string;
                    payload: Json;
                    tenant_id: string;
                };
                Update: {
                    attempts?: number;
                    created_at?: string;
                    id?: string;
                    message_id?: string;
                    payload?: Json;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "email_reply_relays_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            engagements: {
                Row: {
                    age_at_season_start: number | null;
                    age_override_at: string | null;
                    age_override_by: string | null;
                    age_override_reason: string | null;
                    age_review_note: string | null;
                    billing_account_id: string | null;
                    billing_status: string | null;
                    booked_ends_at: string | null;
                    booked_starts_at: string | null;
                    booking_answer: Json | null;
                    cancellation_reason: string | null;
                    cancelled_at: string | null;
                    cancelled_by: string | null;
                    coupon_id: string | null;
                    created_at: string;
                    discount_lines: Json;
                    discount_minor: number;
                    first_discount_minor: number;
                    form_missing_since: string | null;
                    google_event_id: string | null;
                    id: string;
                    offering_id: string;
                    own_monthly_minor: number | null;
                    own_price_note: string | null;
                    own_upfront_minor: number | null;
                    pay_plan: string | null;
                    payment_dunning_attempt_count: number;
                    payment_dunning_next_at: string | null;
                    payment_received_at: string | null;
                    penalty_applied_at: string | null;
                    person_id: string;
                    provider_customer_ref: string | null;
                    scheduling_hold_id: string | null;
                    season_id: string | null;
                    status: string;
                    tenant_id: string;
                    term_price: Json | null;
                    updated_at: string;
                    waiver_48h_reminded_at: string | null;
                    waiver_5d_reminded_at: string | null;
                    waiver_deadline: string | null;
                    waiver_evidence_id: string | null;
                };
                Insert: {
                    age_at_season_start?: number | null;
                    age_override_at?: string | null;
                    age_override_by?: string | null;
                    age_override_reason?: string | null;
                    age_review_note?: string | null;
                    billing_account_id?: string | null;
                    billing_status?: string | null;
                    booked_ends_at?: string | null;
                    booked_starts_at?: string | null;
                    booking_answer?: Json | null;
                    cancellation_reason?: string | null;
                    cancelled_at?: string | null;
                    cancelled_by?: string | null;
                    coupon_id?: string | null;
                    created_at?: string;
                    discount_lines?: Json;
                    discount_minor?: number;
                    first_discount_minor?: number;
                    form_missing_since?: string | null;
                    google_event_id?: string | null;
                    id?: string;
                    offering_id: string;
                    own_monthly_minor?: number | null;
                    own_price_note?: string | null;
                    own_upfront_minor?: number | null;
                    pay_plan?: string | null;
                    payment_dunning_attempt_count?: number;
                    payment_dunning_next_at?: string | null;
                    payment_received_at?: string | null;
                    penalty_applied_at?: string | null;
                    person_id: string;
                    provider_customer_ref?: string | null;
                    scheduling_hold_id?: string | null;
                    season_id?: string | null;
                    status?: string;
                    tenant_id: string;
                    term_price?: Json | null;
                    updated_at?: string;
                    waiver_48h_reminded_at?: string | null;
                    waiver_5d_reminded_at?: string | null;
                    waiver_deadline?: string | null;
                    waiver_evidence_id?: string | null;
                };
                Update: {
                    age_at_season_start?: number | null;
                    age_override_at?: string | null;
                    age_override_by?: string | null;
                    age_override_reason?: string | null;
                    age_review_note?: string | null;
                    billing_account_id?: string | null;
                    billing_status?: string | null;
                    booked_ends_at?: string | null;
                    booked_starts_at?: string | null;
                    booking_answer?: Json | null;
                    cancellation_reason?: string | null;
                    cancelled_at?: string | null;
                    cancelled_by?: string | null;
                    coupon_id?: string | null;
                    created_at?: string;
                    discount_lines?: Json;
                    discount_minor?: number;
                    first_discount_minor?: number;
                    form_missing_since?: string | null;
                    google_event_id?: string | null;
                    id?: string;
                    offering_id?: string;
                    own_monthly_minor?: number | null;
                    own_price_note?: string | null;
                    own_upfront_minor?: number | null;
                    pay_plan?: string | null;
                    payment_dunning_attempt_count?: number;
                    payment_dunning_next_at?: string | null;
                    payment_received_at?: string | null;
                    penalty_applied_at?: string | null;
                    person_id?: string;
                    provider_customer_ref?: string | null;
                    scheduling_hold_id?: string | null;
                    season_id?: string | null;
                    status?: string;
                    tenant_id?: string;
                    term_price?: Json | null;
                    updated_at?: string;
                    waiver_48h_reminded_at?: string | null;
                    waiver_5d_reminded_at?: string | null;
                    waiver_deadline?: string | null;
                    waiver_evidence_id?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "engagements_age_override_by_fkey";
                        columns: ["age_override_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "engagements_billing_account_id_fkey";
                        columns: ["billing_account_id"];
                        isOneToOne: false;
                        referencedRelation: "billing_accounts";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "engagements_cancelled_by_fkey";
                        columns: ["cancelled_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "engagements_coupon_id_fkey";
                        columns: ["coupon_id"];
                        isOneToOne: false;
                        referencedRelation: "class_discount_coupons";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "engagements_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "engagements_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "engagements_scheduling_hold_id_fkey";
                        columns: ["scheduling_hold_id"];
                        isOneToOne: false;
                        referencedRelation: "scheduling_holds";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "engagements_season_id_fkey";
                        columns: ["season_id"];
                        isOneToOne: false;
                        referencedRelation: "seasons";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "engagements_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "engagements_waiver_evidence_id_fkey";
                        columns: ["waiver_evidence_id"];
                        isOneToOne: false;
                        referencedRelation: "waiver_evidence";
                        referencedColumns: ["id"];
                    }
                ];
            };
            enrolment_resume_drafts: {
                Row: {
                    created_at: string;
                    engagement_id: string | null;
                    expires_at: string;
                    id: string;
                    resume_key: string;
                    state_json: Json;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    created_at?: string;
                    engagement_id?: string | null;
                    expires_at: string;
                    id?: string;
                    resume_key: string;
                    state_json: Json;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    created_at?: string;
                    engagement_id?: string | null;
                    expires_at?: string;
                    id?: string;
                    resume_key?: string;
                    state_json?: Json;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "enrolment_resume_drafts_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "enrolment_resume_drafts_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            expense_categories: {
                Row: {
                    catalog_key: string | null;
                    color: string | null;
                    created_at: string;
                    description: string | null;
                    id: string;
                    is_active: boolean;
                    is_vat_eligible: boolean;
                    name: string;
                    sort_order: number;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    catalog_key?: string | null;
                    color?: string | null;
                    created_at?: string;
                    description?: string | null;
                    id?: string;
                    is_active?: boolean;
                    is_vat_eligible?: boolean;
                    name: string;
                    sort_order?: number;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    catalog_key?: string | null;
                    color?: string | null;
                    created_at?: string;
                    description?: string | null;
                    id?: string;
                    is_active?: boolean;
                    is_vat_eligible?: boolean;
                    name?: string;
                    sort_order?: number;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "expense_categories_catalog_key_fkey";
                        columns: ["catalog_key"];
                        isOneToOne: false;
                        referencedRelation: "expense_category_catalog";
                        referencedColumns: ["key"];
                    },
                    {
                        foreignKeyName: "expense_categories_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            expense_category_catalog: {
                Row: {
                    is_vat_eligible: boolean;
                    key: string;
                    name_en: string;
                    name_he: string;
                    sort_order: number;
                };
                Insert: {
                    is_vat_eligible: boolean;
                    key: string;
                    name_en: string;
                    name_he: string;
                    sort_order: number;
                };
                Update: {
                    is_vat_eligible?: boolean;
                    key?: string;
                    name_en?: string;
                    name_he?: string;
                    sort_order?: number;
                };
                Relationships: [];
            };
            expenses: {
                Row: {
                    category_id: string;
                    corrects_expense_id: string | null;
                    created_at: string;
                    created_by: string;
                    currency: string;
                    description: string;
                    expense_date: string;
                    id: string;
                    import_batch_id: string | null;
                    import_extra: Json | null;
                    import_fingerprint: string | null;
                    pretax_amount_minor: number;
                    receipt_storage_path: string | null;
                    supplier_name: string | null;
                    supplier_vat_number: string | null;
                    tenant_id: string;
                    total_amount_minor: number;
                    vat_amount_minor: number;
                };
                Insert: {
                    category_id: string;
                    corrects_expense_id?: string | null;
                    created_at?: string;
                    created_by: string;
                    currency?: string;
                    description: string;
                    expense_date: string;
                    id: string;
                    import_batch_id?: string | null;
                    import_extra?: Json | null;
                    import_fingerprint?: string | null;
                    pretax_amount_minor: number;
                    receipt_storage_path?: string | null;
                    supplier_name?: string | null;
                    supplier_vat_number?: string | null;
                    tenant_id: string;
                    total_amount_minor: number;
                    vat_amount_minor?: number;
                };
                Update: {
                    category_id?: string;
                    corrects_expense_id?: string | null;
                    created_at?: string;
                    created_by?: string;
                    currency?: string;
                    description?: string;
                    expense_date?: string;
                    id?: string;
                    import_batch_id?: string | null;
                    import_extra?: Json | null;
                    import_fingerprint?: string | null;
                    pretax_amount_minor?: number;
                    receipt_storage_path?: string | null;
                    supplier_name?: string | null;
                    supplier_vat_number?: string | null;
                    tenant_id?: string;
                    total_amount_minor?: number;
                    vat_amount_minor?: number;
                };
                Relationships: [
                    {
                        foreignKeyName: "expenses_category_id_fkey";
                        columns: ["category_id"];
                        isOneToOne: false;
                        referencedRelation: "expense_categories";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "expenses_corrects_expense_id_fkey";
                        columns: ["corrects_expense_id"];
                        isOneToOne: false;
                        referencedRelation: "expenses";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "expenses_created_by_fkey";
                        columns: ["created_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "expenses_import_batch_id_fkey";
                        columns: ["import_batch_id"];
                        isOneToOne: false;
                        referencedRelation: "finance_import_batches";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "expenses_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            feature_definitions: {
                Row: {
                    created_at: string;
                    deprecated_at: string | null;
                    description: string;
                    key: string;
                    profile_gate: string | null;
                    skin_restriction: string | null;
                    successor_key: string | null;
                    tier_minimum: Database["public"]["Enums"]["tenant_plan"];
                };
                Insert: {
                    created_at?: string;
                    deprecated_at?: string | null;
                    description: string;
                    key: string;
                    profile_gate?: string | null;
                    skin_restriction?: string | null;
                    successor_key?: string | null;
                    tier_minimum: Database["public"]["Enums"]["tenant_plan"];
                };
                Update: {
                    created_at?: string;
                    deprecated_at?: string | null;
                    description?: string;
                    key?: string;
                    profile_gate?: string | null;
                    skin_restriction?: string | null;
                    successor_key?: string | null;
                    tier_minimum?: Database["public"]["Enums"]["tenant_plan"];
                };
                Relationships: [
                    {
                        foreignKeyName: "feature_definitions_skin_restriction_fkey";
                        columns: ["skin_restriction"];
                        isOneToOne: false;
                        referencedRelation: "verticals";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "feature_definitions_successor_key_fkey";
                        columns: ["successor_key"];
                        isOneToOne: false;
                        referencedRelation: "feature_definitions";
                        referencedColumns: ["key"];
                    }
                ];
            };
            finance_import_batches: {
                Row: {
                    created_at: string;
                    created_by: string;
                    expense_count: number;
                    file_fingerprint: string | null;
                    file_name: string;
                    id: string;
                    income_count: number;
                    mapping: Json;
                    receipts_matched_count: number;
                    sheet_name: string | null;
                    skipped_count: number;
                    tenant_id: string;
                    undone_at: string | null;
                    undone_by: string | null;
                };
                Insert: {
                    created_at?: string;
                    created_by: string;
                    expense_count?: number;
                    file_fingerprint?: string | null;
                    file_name: string;
                    id?: string;
                    income_count?: number;
                    mapping?: Json;
                    receipts_matched_count?: number;
                    sheet_name?: string | null;
                    skipped_count?: number;
                    tenant_id: string;
                    undone_at?: string | null;
                    undone_by?: string | null;
                };
                Update: {
                    created_at?: string;
                    created_by?: string;
                    expense_count?: number;
                    file_fingerprint?: string | null;
                    file_name?: string;
                    id?: string;
                    income_count?: number;
                    mapping?: Json;
                    receipts_matched_count?: number;
                    sheet_name?: string | null;
                    skipped_count?: number;
                    tenant_id?: string;
                    undone_at?: string | null;
                    undone_by?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "finance_import_batches_created_by_fkey";
                        columns: ["created_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "finance_import_batches_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "finance_import_batches_undone_by_fkey";
                        columns: ["undone_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    }
                ];
            };
            grow_webhook_secrets: {
                Row: {
                    created_at: string;
                    expires_at: string | null;
                    id: string;
                    key_version: number;
                    rotated_at: string | null;
                    secret_enc: string;
                    tenant_id: string;
                };
                Insert: {
                    created_at?: string;
                    expires_at?: string | null;
                    id?: string;
                    key_version?: number;
                    rotated_at?: string | null;
                    secret_enc: string;
                    tenant_id: string;
                };
                Update: {
                    created_at?: string;
                    expires_at?: string | null;
                    id?: string;
                    key_version?: number;
                    rotated_at?: string | null;
                    secret_enc?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "grow_webhook_secrets_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            health_fund_visits: {
                Row: {
                    app: string;
                    created_at: string;
                    created_by: string | null;
                    id: string;
                    offering_id: string;
                    paid_at: string | null;
                    session_date: string;
                    tenant_id: string;
                    visitor_name: string;
                };
                Insert: {
                    app: string;
                    created_at?: string;
                    created_by?: string | null;
                    id?: string;
                    offering_id: string;
                    paid_at?: string | null;
                    session_date: string;
                    tenant_id: string;
                    visitor_name: string;
                };
                Update: {
                    app?: string;
                    created_at?: string;
                    created_by?: string | null;
                    id?: string;
                    offering_id?: string;
                    paid_at?: string | null;
                    session_date?: string;
                    tenant_id?: string;
                    visitor_name?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "health_fund_visits_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "health_fund_visits_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            import_sheet_batches: {
                Row: {
                    batch_id: string;
                    batch_kind: string;
                    created_at: string;
                    sheet_id: string;
                    tab_name: string | null;
                    tenant_id: string;
                };
                Insert: {
                    batch_id: string;
                    batch_kind: string;
                    created_at?: string;
                    sheet_id: string;
                    tab_name?: string | null;
                    tenant_id: string;
                };
                Update: {
                    batch_id?: string;
                    batch_kind?: string;
                    created_at?: string;
                    sheet_id?: string;
                    tab_name?: string | null;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "import_sheet_batches_sheet_id_fkey";
                        columns: ["sheet_id"];
                        isOneToOne: false;
                        referencedRelation: "import_sheets";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "import_sheet_batches_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            import_sheets: {
                Row: {
                    content_type: string | null;
                    file_name: string;
                    file_path: string;
                    fingerprint: string;
                    id: string;
                    kind: string;
                    last_import_at: string | null;
                    last_result: Json | null;
                    last_used_at: string;
                    replaced_at: string | null;
                    size_bytes: number;
                    tab_mappings: Json;
                    tenant_id: string;
                    uploaded_at: string;
                    uploaded_by: string | null;
                };
                Insert: {
                    content_type?: string | null;
                    file_name: string;
                    file_path: string;
                    fingerprint: string;
                    id?: string;
                    kind: string;
                    last_import_at?: string | null;
                    last_result?: Json | null;
                    last_used_at?: string;
                    replaced_at?: string | null;
                    size_bytes: number;
                    tab_mappings?: Json;
                    tenant_id: string;
                    uploaded_at?: string;
                    uploaded_by?: string | null;
                };
                Update: {
                    content_type?: string | null;
                    file_name?: string;
                    file_path?: string;
                    fingerprint?: string;
                    id?: string;
                    kind?: string;
                    last_import_at?: string | null;
                    last_result?: Json | null;
                    last_used_at?: string;
                    replaced_at?: string | null;
                    size_bytes?: number;
                    tab_mappings?: Json;
                    tenant_id?: string;
                    uploaded_at?: string;
                    uploaded_by?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "import_sheets_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "import_sheets_uploaded_by_fkey";
                        columns: ["uploaded_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    }
                ];
            };
            import_waiting_rows: {
                Row: {
                    batch_id: string;
                    cells: Json;
                    created_at: string;
                    date_reason: string | null;
                    done_at: string | null;
                    done_by: string | null;
                    fingerprint: string;
                    id: string;
                    needs: string[];
                    outcome: string | null;
                    row_data: Json;
                    row_number: number | null;
                    tenant_id: string;
                };
                Insert: {
                    batch_id: string;
                    cells?: Json;
                    created_at?: string;
                    date_reason?: string | null;
                    done_at?: string | null;
                    done_by?: string | null;
                    fingerprint: string;
                    id?: string;
                    needs: string[];
                    outcome?: string | null;
                    row_data: Json;
                    row_number?: number | null;
                    tenant_id: string;
                };
                Update: {
                    batch_id?: string;
                    cells?: Json;
                    created_at?: string;
                    date_reason?: string | null;
                    done_at?: string | null;
                    done_by?: string | null;
                    fingerprint?: string;
                    id?: string;
                    needs?: string[];
                    outcome?: string | null;
                    row_data?: Json;
                    row_number?: number | null;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "import_waiting_rows_batch_id_fkey";
                        columns: ["batch_id"];
                        isOneToOne: false;
                        referencedRelation: "finance_import_batches";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "import_waiting_rows_done_by_fkey";
                        columns: ["done_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "import_waiting_rows_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            imported_income: {
                Row: {
                    amount_minor: number;
                    batch_id: string;
                    created_at: string;
                    description: string | null;
                    exchange_rate: number | null;
                    extra: Json;
                    fingerprint: string;
                    id: string;
                    income_date: string;
                    job_name: string | null;
                    no_receipts_or_sign_in: boolean;
                    original_amount_minor: number | null;
                    original_currency: string | null;
                    payer_email: string | null;
                    payer_name: string | null;
                    payment_id: string | null;
                    payment_method: string | null;
                    person_id: string | null;
                    person_set_by_studio: boolean;
                    receipt_batch_id: string | null;
                    receipt_book: string | null;
                    receipt_comment: string | null;
                    receipt_extra: Json;
                    receipt_number: string | null;
                    send_to_client: boolean | null;
                    studio_method: string | null;
                    suggested_person_id: string | null;
                    tenant_id: string;
                };
                Insert: {
                    amount_minor: number;
                    batch_id: string;
                    created_at?: string;
                    description?: string | null;
                    exchange_rate?: number | null;
                    extra?: Json;
                    fingerprint: string;
                    id?: string;
                    income_date: string;
                    job_name?: string | null;
                    no_receipts_or_sign_in?: boolean;
                    original_amount_minor?: number | null;
                    original_currency?: string | null;
                    payer_email?: string | null;
                    payer_name?: string | null;
                    payment_id?: string | null;
                    payment_method?: string | null;
                    person_id?: string | null;
                    person_set_by_studio?: boolean;
                    receipt_batch_id?: string | null;
                    receipt_book?: string | null;
                    receipt_comment?: string | null;
                    receipt_extra?: Json;
                    receipt_number?: string | null;
                    send_to_client?: boolean | null;
                    studio_method?: string | null;
                    suggested_person_id?: string | null;
                    tenant_id: string;
                };
                Update: {
                    amount_minor?: number;
                    batch_id?: string;
                    created_at?: string;
                    description?: string | null;
                    exchange_rate?: number | null;
                    extra?: Json;
                    fingerprint?: string;
                    id?: string;
                    income_date?: string;
                    job_name?: string | null;
                    no_receipts_or_sign_in?: boolean;
                    original_amount_minor?: number | null;
                    original_currency?: string | null;
                    payer_email?: string | null;
                    payer_name?: string | null;
                    payment_id?: string | null;
                    payment_method?: string | null;
                    person_id?: string | null;
                    person_set_by_studio?: boolean;
                    receipt_batch_id?: string | null;
                    receipt_book?: string | null;
                    receipt_comment?: string | null;
                    receipt_extra?: Json;
                    receipt_number?: string | null;
                    send_to_client?: boolean | null;
                    studio_method?: string | null;
                    suggested_person_id?: string | null;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "imported_income_batch_id_fkey";
                        columns: ["batch_id"];
                        isOneToOne: false;
                        referencedRelation: "finance_import_batches";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "imported_income_payment_id_fkey";
                        columns: ["payment_id"];
                        isOneToOne: false;
                        referencedRelation: "payments";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "imported_income_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "imported_income_receipt_batch_id_fkey";
                        columns: ["receipt_batch_id"];
                        isOneToOne: false;
                        referencedRelation: "finance_import_batches";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "imported_income_suggested_person_id_fkey";
                        columns: ["suggested_person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "imported_income_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            invoicing_token_cache: {
                Row: {
                    expires_at: string;
                    tenant_id: string;
                    token: string;
                };
                Insert: {
                    expires_at: string;
                    tenant_id: string;
                    token: string;
                };
                Update: {
                    expires_at?: string;
                    tenant_id?: string;
                    token?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "invoicing_token_cache_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            job_details: {
                Row: {
                    auto_status: string | null;
                    contract_pdf_pending: boolean;
                    created_at: string;
                    engagement_id: string;
                    gallery_released_at: string | null;
                    gallery_shared_at: string | null;
                    gallery_url: string | null;
                    job_status: string;
                    lead_id: string | null;
                    location: string | null;
                    notes: string | null;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    auto_status?: string | null;
                    contract_pdf_pending?: boolean;
                    created_at?: string;
                    engagement_id: string;
                    gallery_released_at?: string | null;
                    gallery_shared_at?: string | null;
                    gallery_url?: string | null;
                    job_status?: string;
                    lead_id?: string | null;
                    location?: string | null;
                    notes?: string | null;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    auto_status?: string | null;
                    contract_pdf_pending?: boolean;
                    created_at?: string;
                    engagement_id?: string;
                    gallery_released_at?: string | null;
                    gallery_shared_at?: string | null;
                    gallery_url?: string | null;
                    job_status?: string;
                    lead_id?: string | null;
                    location?: string | null;
                    notes?: string | null;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "job_details_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: true;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "job_details_lead_id_fkey";
                        columns: ["lead_id"];
                        isOneToOne: false;
                        referencedRelation: "leads";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "job_details_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            job_payment_requests: {
                Row: {
                    amount_minor: number;
                    class_card_id: string | null;
                    coupon_id: string | null;
                    created_at: string;
                    created_by: string | null;
                    currency: string;
                    discount_lines: Json;
                    discount_minor: number;
                    due_date: string | null;
                    due_follows_project: boolean;
                    due_reminder_sent_at: string | null;
                    engagement_id: string;
                    id: string;
                    label: string;
                    list_amount_minor: number | null;
                    max_installments: number;
                    original_amount_minor: number | null;
                    overdue_reminder_sent_at: string | null;
                    paid_at: string | null;
                    payment_id: string | null;
                    public_token: string;
                    refund_note: string | null;
                    refunded_at: string | null;
                    rest_of_request_id: string | null;
                    sent_at: string | null;
                    shop_order_id: string | null;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    amount_minor: number;
                    class_card_id?: string | null;
                    coupon_id?: string | null;
                    created_at?: string;
                    created_by?: string | null;
                    currency?: string;
                    discount_lines?: Json;
                    discount_minor?: number;
                    due_date?: string | null;
                    due_follows_project?: boolean;
                    due_reminder_sent_at?: string | null;
                    engagement_id: string;
                    id?: string;
                    label: string;
                    list_amount_minor?: number | null;
                    max_installments?: number;
                    original_amount_minor?: number | null;
                    overdue_reminder_sent_at?: string | null;
                    paid_at?: string | null;
                    payment_id?: string | null;
                    public_token?: string;
                    refund_note?: string | null;
                    refunded_at?: string | null;
                    rest_of_request_id?: string | null;
                    sent_at?: string | null;
                    shop_order_id?: string | null;
                    status?: string;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    amount_minor?: number;
                    class_card_id?: string | null;
                    coupon_id?: string | null;
                    created_at?: string;
                    created_by?: string | null;
                    currency?: string;
                    discount_lines?: Json;
                    discount_minor?: number;
                    due_date?: string | null;
                    due_follows_project?: boolean;
                    due_reminder_sent_at?: string | null;
                    engagement_id?: string;
                    id?: string;
                    label?: string;
                    list_amount_minor?: number | null;
                    max_installments?: number;
                    original_amount_minor?: number | null;
                    overdue_reminder_sent_at?: string | null;
                    paid_at?: string | null;
                    payment_id?: string | null;
                    public_token?: string;
                    refund_note?: string | null;
                    refunded_at?: string | null;
                    rest_of_request_id?: string | null;
                    sent_at?: string | null;
                    shop_order_id?: string | null;
                    status?: string;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "job_payment_requests_class_card_id_fkey";
                        columns: ["class_card_id"];
                        isOneToOne: false;
                        referencedRelation: "class_cards";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "job_payment_requests_coupon_id_fkey";
                        columns: ["coupon_id"];
                        isOneToOne: false;
                        referencedRelation: "class_discount_coupons";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "job_payment_requests_created_by_fkey";
                        columns: ["created_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "job_payment_requests_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "job_payment_requests_payment_id_fkey";
                        columns: ["payment_id"];
                        isOneToOne: false;
                        referencedRelation: "payments";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "job_payment_requests_rest_of_request_id_fkey";
                        columns: ["rest_of_request_id"];
                        isOneToOne: false;
                        referencedRelation: "job_payment_requests";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "job_payment_requests_shop_order_id_fkey";
                        columns: ["shop_order_id"];
                        isOneToOne: false;
                        referencedRelation: "shop_orders";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "job_payment_requests_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            job_photo_order_items: {
                Row: {
                    created_at: string;
                    engagement_id: string;
                    file_name: string;
                    id: string;
                    image_key: string;
                    included: boolean;
                    kind: string;
                    order_id: string;
                    price_minor: number;
                    product_id: string | null;
                    product_name_en: string | null;
                    product_name_he: string | null;
                    product_size: string | null;
                    tenant_id: string;
                    voided_at: string | null;
                };
                Insert: {
                    created_at?: string;
                    engagement_id: string;
                    file_name: string;
                    id?: string;
                    image_key: string;
                    included?: boolean;
                    kind?: string;
                    order_id: string;
                    price_minor: number;
                    product_id?: string | null;
                    product_name_en?: string | null;
                    product_name_he?: string | null;
                    product_size?: string | null;
                    tenant_id: string;
                    voided_at?: string | null;
                };
                Update: {
                    created_at?: string;
                    engagement_id?: string;
                    file_name?: string;
                    id?: string;
                    image_key?: string;
                    included?: boolean;
                    kind?: string;
                    order_id?: string;
                    price_minor?: number;
                    product_id?: string | null;
                    product_name_en?: string | null;
                    product_name_he?: string | null;
                    product_size?: string | null;
                    tenant_id?: string;
                    voided_at?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "job_photo_order_items_order_id_fkey";
                        columns: ["order_id"];
                        isOneToOne: false;
                        referencedRelation: "job_photo_orders";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "job_photo_order_items_product_id_fkey";
                        columns: ["product_id"];
                        isOneToOne: false;
                        referencedRelation: "tenant_photo_products";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "job_photo_order_items_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            job_photo_orders: {
                Row: {
                    all_photos: boolean;
                    cancelled_at: string | null;
                    created_at: string;
                    currency: string;
                    delivered_at: string | null;
                    delivery_url: string | null;
                    engagement_id: string;
                    id: string;
                    included_count: number;
                    job_payment_request_id: string | null;
                    paid_at: string | null;
                    pay_by_cash: boolean;
                    pay_method: string | null;
                    person_id: string | null;
                    photo_count: number;
                    product_count: number;
                    proof_path: string | null;
                    proof_reminded_at: string | null;
                    proof_reminders_sent: number;
                    proof_requested: boolean;
                    proof_sent_at: string | null;
                    refunded_at: string | null;
                    status: string;
                    tenant_id: string;
                    total_minor: number;
                    updated_at: string;
                };
                Insert: {
                    all_photos?: boolean;
                    cancelled_at?: string | null;
                    created_at?: string;
                    currency: string;
                    delivered_at?: string | null;
                    delivery_url?: string | null;
                    engagement_id: string;
                    id?: string;
                    included_count?: number;
                    job_payment_request_id?: string | null;
                    paid_at?: string | null;
                    pay_by_cash?: boolean;
                    pay_method?: string | null;
                    person_id?: string | null;
                    photo_count: number;
                    product_count?: number;
                    proof_path?: string | null;
                    proof_reminded_at?: string | null;
                    proof_reminders_sent?: number;
                    proof_requested?: boolean;
                    proof_sent_at?: string | null;
                    refunded_at?: string | null;
                    status?: string;
                    tenant_id: string;
                    total_minor: number;
                    updated_at?: string;
                };
                Update: {
                    all_photos?: boolean;
                    cancelled_at?: string | null;
                    created_at?: string;
                    currency?: string;
                    delivered_at?: string | null;
                    delivery_url?: string | null;
                    engagement_id?: string;
                    id?: string;
                    included_count?: number;
                    job_payment_request_id?: string | null;
                    paid_at?: string | null;
                    pay_by_cash?: boolean;
                    pay_method?: string | null;
                    person_id?: string | null;
                    photo_count?: number;
                    product_count?: number;
                    proof_path?: string | null;
                    proof_reminded_at?: string | null;
                    proof_reminders_sent?: number;
                    proof_requested?: boolean;
                    proof_sent_at?: string | null;
                    refunded_at?: string | null;
                    status?: string;
                    tenant_id?: string;
                    total_minor?: number;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "job_photo_orders_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "job_photo_shops";
                        referencedColumns: ["engagement_id"];
                    },
                    {
                        foreignKeyName: "job_photo_orders_job_payment_request_id_fkey";
                        columns: ["job_payment_request_id"];
                        isOneToOne: true;
                        referencedRelation: "job_payment_requests";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "job_photo_orders_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "job_photo_orders_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            job_photo_shop_photos: {
                Row: {
                    created_at: string;
                    created_by: string | null;
                    engagement_id: string;
                    file_name: string;
                    id: string;
                    position: number;
                    storage_path: string;
                    tenant_id: string;
                };
                Insert: {
                    created_at?: string;
                    created_by?: string | null;
                    engagement_id: string;
                    file_name: string;
                    id?: string;
                    position?: number;
                    storage_path: string;
                    tenant_id: string;
                };
                Update: {
                    created_at?: string;
                    created_by?: string | null;
                    engagement_id?: string;
                    file_name?: string;
                    id?: string;
                    position?: number;
                    storage_path?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "job_photo_shop_photos_created_by_fkey";
                        columns: ["created_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "job_photo_shop_photos_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "job_photo_shop_photos_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            job_photo_shops: {
                Row: {
                    all_photos_price_minor: number | null;
                    closes_at: string;
                    created_at: string;
                    currency: string;
                    engagement_id: string;
                    gallery_key: string | null;
                    gallery_name: string | null;
                    gallery_web_url: string | null;
                    included_photos: number;
                    price_per_photo_minor: number | null;
                    provider: string;
                    smugmug_check: Json | null;
                    smugmug_checked_at: string | null;
                    smugmug_photos: Json | null;
                    smugmug_photos_refreshed_at: string | null;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    all_photos_price_minor?: number | null;
                    closes_at: string;
                    created_at?: string;
                    currency?: string;
                    engagement_id: string;
                    gallery_key?: string | null;
                    gallery_name?: string | null;
                    gallery_web_url?: string | null;
                    included_photos?: number;
                    price_per_photo_minor?: number | null;
                    provider?: string;
                    smugmug_check?: Json | null;
                    smugmug_checked_at?: string | null;
                    smugmug_photos?: Json | null;
                    smugmug_photos_refreshed_at?: string | null;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    all_photos_price_minor?: number | null;
                    closes_at?: string;
                    created_at?: string;
                    currency?: string;
                    engagement_id?: string;
                    gallery_key?: string | null;
                    gallery_name?: string | null;
                    gallery_web_url?: string | null;
                    included_photos?: number;
                    price_per_photo_minor?: number | null;
                    provider?: string;
                    smugmug_check?: Json | null;
                    smugmug_checked_at?: string | null;
                    smugmug_photos?: Json | null;
                    smugmug_photos_refreshed_at?: string | null;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "job_photo_shops_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: true;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "job_photo_shops_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            lead_digest_optouts: {
                Row: {
                    created_at: string;
                    tenant_id: string;
                    user_id: string;
                };
                Insert: {
                    created_at?: string;
                    tenant_id: string;
                    user_id: string;
                };
                Update: {
                    created_at?: string;
                    tenant_id?: string;
                    user_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "lead_digest_optouts_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "lead_digest_optouts_user_id_fkey";
                        columns: ["user_id"];
                        isOneToOne: true;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    }
                ];
            };
            lead_form_invites: {
                Row: {
                    created_at: string;
                    created_by: string | null;
                    expires_at: string;
                    form_id: string | null;
                    id: string;
                    lead_id: string | null;
                    recipient_email: string;
                    recipient_name: string | null;
                    tenant_id: string;
                    token_hash: string;
                    used_at: string | null;
                };
                Insert: {
                    created_at?: string;
                    created_by?: string | null;
                    expires_at?: string;
                    form_id?: string | null;
                    id?: string;
                    lead_id?: string | null;
                    recipient_email: string;
                    recipient_name?: string | null;
                    tenant_id: string;
                    token_hash: string;
                    used_at?: string | null;
                };
                Update: {
                    created_at?: string;
                    created_by?: string | null;
                    expires_at?: string;
                    form_id?: string | null;
                    id?: string;
                    lead_id?: string | null;
                    recipient_email?: string;
                    recipient_name?: string | null;
                    tenant_id?: string;
                    token_hash?: string;
                    used_at?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "lead_form_invites_created_by_fkey";
                        columns: ["created_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "lead_form_invites_form_id_fkey";
                        columns: ["form_id"];
                        isOneToOne: false;
                        referencedRelation: "lead_forms";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "lead_form_invites_lead_id_fkey";
                        columns: ["lead_id"];
                        isOneToOne: false;
                        referencedRelation: "leads";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "lead_form_invites_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            lead_forms: {
                Row: {
                    active: boolean;
                    created_at: string;
                    ends_on: string | null;
                    id: string;
                    image_url: string | null;
                    intro_en: string | null;
                    intro_he: string | null;
                    name: string;
                    offering_id: string | null;
                    question_keys: string[] | null;
                    slug: string;
                    tenant_id: string;
                    title_en: string | null;
                    title_he: string | null;
                    updated_at: string;
                };
                Insert: {
                    active?: boolean;
                    created_at?: string;
                    ends_on?: string | null;
                    id?: string;
                    image_url?: string | null;
                    intro_en?: string | null;
                    intro_he?: string | null;
                    name: string;
                    offering_id?: string | null;
                    question_keys?: string[] | null;
                    slug: string;
                    tenant_id: string;
                    title_en?: string | null;
                    title_he?: string | null;
                    updated_at?: string;
                };
                Update: {
                    active?: boolean;
                    created_at?: string;
                    ends_on?: string | null;
                    id?: string;
                    image_url?: string | null;
                    intro_en?: string | null;
                    intro_he?: string | null;
                    name?: string;
                    offering_id?: string | null;
                    question_keys?: string[] | null;
                    slug?: string;
                    tenant_id?: string;
                    title_en?: string | null;
                    title_he?: string | null;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "lead_forms_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "lead_forms_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            lead_trials: {
                Row: {
                    created_at: string;
                    id: string;
                    lead_id: string;
                    offered_at: string | null;
                    offering_id: string;
                    sent_at: string | null;
                    tenant_id: string;
                    trial_date: string | null;
                    updated_at: string;
                    waitlist_at: string | null;
                };
                Insert: {
                    created_at?: string;
                    id?: string;
                    lead_id: string;
                    offered_at?: string | null;
                    offering_id: string;
                    sent_at?: string | null;
                    tenant_id: string;
                    trial_date?: string | null;
                    updated_at?: string;
                    waitlist_at?: string | null;
                };
                Update: {
                    created_at?: string;
                    id?: string;
                    lead_id?: string;
                    offered_at?: string | null;
                    offering_id?: string;
                    sent_at?: string | null;
                    tenant_id?: string;
                    trial_date?: string | null;
                    updated_at?: string;
                    waitlist_at?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "lead_trials_lead_id_fkey";
                        columns: ["lead_id"];
                        isOneToOne: false;
                        referencedRelation: "leads";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "lead_trials_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "lead_trials_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            leads: {
                Row: {
                    answers: Json;
                    campaign: string | null;
                    channel: string;
                    child_birth_date: string | null;
                    child_name: string | null;
                    company: string | null;
                    converted_account_id: string | null;
                    converted_at: string | null;
                    converted_engagement_id: string | null;
                    created_at: string;
                    deal_value_minor: number | null;
                    email: string | null;
                    event_date: string | null;
                    form_id: string | null;
                    id: string;
                    interest: string | null;
                    language: string | null;
                    last_communication_note: string | null;
                    last_contacted_at: string | null;
                    marketing_consent: boolean;
                    name: string;
                    next_follow_up_at: string | null;
                    note: string | null;
                    offering_id: string | null;
                    phone: string | null;
                    referred_by_name: string | null;
                    referred_by_person_id: string | null;
                    source_id: string | null;
                    source_ref: string | null;
                    stage: string;
                    suggested_engagement_id: string | null;
                    tenant_id: string;
                    title: string | null;
                    trial_person_id: string | null;
                    trial_requested_at: string | null;
                    trial_waiver_evidence_id: string | null;
                    updated_at: string;
                };
                Insert: {
                    answers?: Json;
                    campaign?: string | null;
                    channel?: string;
                    child_birth_date?: string | null;
                    child_name?: string | null;
                    company?: string | null;
                    converted_account_id?: string | null;
                    converted_at?: string | null;
                    converted_engagement_id?: string | null;
                    created_at?: string;
                    deal_value_minor?: number | null;
                    email?: string | null;
                    event_date?: string | null;
                    form_id?: string | null;
                    id?: string;
                    interest?: string | null;
                    language?: string | null;
                    last_communication_note?: string | null;
                    last_contacted_at?: string | null;
                    marketing_consent?: boolean;
                    name: string;
                    next_follow_up_at?: string | null;
                    note?: string | null;
                    offering_id?: string | null;
                    phone?: string | null;
                    referred_by_name?: string | null;
                    referred_by_person_id?: string | null;
                    source_id?: string | null;
                    source_ref?: string | null;
                    stage?: string;
                    suggested_engagement_id?: string | null;
                    tenant_id: string;
                    title?: string | null;
                    trial_person_id?: string | null;
                    trial_requested_at?: string | null;
                    trial_waiver_evidence_id?: string | null;
                    updated_at?: string;
                };
                Update: {
                    answers?: Json;
                    campaign?: string | null;
                    channel?: string;
                    child_birth_date?: string | null;
                    child_name?: string | null;
                    company?: string | null;
                    converted_account_id?: string | null;
                    converted_at?: string | null;
                    converted_engagement_id?: string | null;
                    created_at?: string;
                    deal_value_minor?: number | null;
                    email?: string | null;
                    event_date?: string | null;
                    form_id?: string | null;
                    id?: string;
                    interest?: string | null;
                    language?: string | null;
                    last_communication_note?: string | null;
                    last_contacted_at?: string | null;
                    marketing_consent?: boolean;
                    name?: string;
                    next_follow_up_at?: string | null;
                    note?: string | null;
                    offering_id?: string | null;
                    phone?: string | null;
                    referred_by_name?: string | null;
                    referred_by_person_id?: string | null;
                    source_id?: string | null;
                    source_ref?: string | null;
                    stage?: string;
                    suggested_engagement_id?: string | null;
                    tenant_id?: string;
                    title?: string | null;
                    trial_person_id?: string | null;
                    trial_requested_at?: string | null;
                    trial_waiver_evidence_id?: string | null;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "leads_converted_account_id_fkey";
                        columns: ["converted_account_id"];
                        isOneToOne: false;
                        referencedRelation: "accounts";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "leads_converted_engagement_id_fkey";
                        columns: ["converted_engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "leads_form_id_fkey";
                        columns: ["form_id"];
                        isOneToOne: false;
                        referencedRelation: "lead_forms";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "leads_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "leads_referred_by_person_id_fkey";
                        columns: ["referred_by_person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "leads_source_id_fkey";
                        columns: ["source_id"];
                        isOneToOne: false;
                        referencedRelation: "client_sources";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "leads_suggested_engagement_id_fkey";
                        columns: ["suggested_engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "leads_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "leads_trial_person_id_fkey";
                        columns: ["trial_person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "leads_trial_waiver_evidence_id_fkey";
                        columns: ["trial_waiver_evidence_id"];
                        isOneToOne: false;
                        referencedRelation: "waiver_evidence";
                        referencedColumns: ["id"];
                    }
                ];
            };
            legal_acceptances: {
                Row: {
                    accepted_at: string;
                    accepted_by_role: string;
                    document: string;
                    document_version: string;
                    engagement_id: string | null;
                    id: string;
                    ip_address: unknown;
                    language: string | null;
                    tenant_id: string;
                    user_agent: string | null;
                    user_id: string | null;
                };
                Insert: {
                    accepted_at?: string;
                    accepted_by_role?: string;
                    document: string;
                    document_version: string;
                    engagement_id?: string | null;
                    id?: string;
                    ip_address?: unknown;
                    language?: string | null;
                    tenant_id: string;
                    user_agent?: string | null;
                    user_id?: string | null;
                };
                Update: {
                    accepted_at?: string;
                    accepted_by_role?: string;
                    document?: string;
                    document_version?: string;
                    engagement_id?: string | null;
                    id?: string;
                    ip_address?: unknown;
                    language?: string | null;
                    tenant_id?: string;
                    user_agent?: string | null;
                    user_id?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "legal_acceptances_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "legal_acceptances_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            notification_log: {
                Row: {
                    body_preview: string | null;
                    channel: string;
                    created_at: string;
                    external_msg_id: string | null;
                    failure_reason: string | null;
                    id: string;
                    recipient_account_member_id: string | null;
                    recipient_email: string | null;
                    recipient_person_id: string | null;
                    recipient_phone: string | null;
                    sent_at: string | null;
                    status: string;
                    subject: string | null;
                    template_name: string;
                    tenant_id: string;
                    variables: Json | null;
                };
                Insert: {
                    body_preview?: string | null;
                    channel?: string;
                    created_at?: string;
                    external_msg_id?: string | null;
                    failure_reason?: string | null;
                    id?: string;
                    recipient_account_member_id?: string | null;
                    recipient_email?: string | null;
                    recipient_person_id?: string | null;
                    recipient_phone?: string | null;
                    sent_at?: string | null;
                    status?: string;
                    subject?: string | null;
                    template_name: string;
                    tenant_id: string;
                    variables?: Json | null;
                };
                Update: {
                    body_preview?: string | null;
                    channel?: string;
                    created_at?: string;
                    external_msg_id?: string | null;
                    failure_reason?: string | null;
                    id?: string;
                    recipient_account_member_id?: string | null;
                    recipient_email?: string | null;
                    recipient_person_id?: string | null;
                    recipient_phone?: string | null;
                    sent_at?: string | null;
                    status?: string;
                    subject?: string | null;
                    template_name?: string;
                    tenant_id?: string;
                    variables?: Json | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "notification_log_recipient_account_member_id_fkey";
                        columns: ["recipient_account_member_id"];
                        isOneToOne: false;
                        referencedRelation: "account_members";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "notification_log_recipient_person_id_fkey";
                        columns: ["recipient_person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "notification_log_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            offering_requirements: {
                Row: {
                    config: Json | null;
                    created_at: string;
                    id: string;
                    offering_id: string;
                    requirement_template_id: string | null;
                    tenant_id: string;
                };
                Insert: {
                    config?: Json | null;
                    created_at?: string;
                    id?: string;
                    offering_id: string;
                    requirement_template_id?: string | null;
                    tenant_id: string;
                };
                Update: {
                    config?: Json | null;
                    created_at?: string;
                    id?: string;
                    offering_id?: string;
                    requirement_template_id?: string | null;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "offering_requirements_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "offering_requirements_requirement_template_id_fkey";
                        columns: ["requirement_template_id"];
                        isOneToOne: false;
                        referencedRelation: "requirement_templates";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "offering_requirements_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            offering_sessions: {
                Row: {
                    created_at: string;
                    end_time: string;
                    id: string;
                    offering_id: string;
                    session_date: string;
                    start_time: string;
                    tenant_id: string;
                };
                Insert: {
                    created_at?: string;
                    end_time: string;
                    id?: string;
                    offering_id: string;
                    session_date: string;
                    start_time: string;
                    tenant_id: string;
                };
                Update: {
                    created_at?: string;
                    end_time?: string;
                    id?: string;
                    offering_id?: string;
                    session_date?: string;
                    start_time?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "offering_sessions_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "offering_sessions_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            offerings: {
                Row: {
                    billing_interval: string | null;
                    billing_mode: string;
                    booking_deposit: boolean;
                    booking_texts: Json | null;
                    category_id: string | null;
                    cover_image_path: string | null;
                    created_at: string;
                    currency: string;
                    day_of_week: number | null;
                    delivery_mode: string;
                    deposit_percent: number | null;
                    duration_mins: number | null;
                    early_price_per_class_minor: number | null;
                    end_time: string | null;
                    id: string;
                    is_public: boolean;
                    location: string | null;
                    max_age: number | null;
                    max_capacity: number;
                    min_age: number | null;
                    min_price_per_class_minor: number | null;
                    name: string;
                    offering_type: string;
                    online_booking: boolean;
                    photos_included: number;
                    price_display: string;
                    price_minor: number;
                    price_per_class_minor: number | null;
                    quote_request: boolean | null;
                    release_unpaid: boolean;
                    renewal_policy: string;
                    season_id: string | null;
                    setup_fee_minor: number;
                    staff_id: string | null;
                    start_time: string | null;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                    video_link: string | null;
                    waiver_required: boolean;
                };
                Insert: {
                    billing_interval?: string | null;
                    billing_mode?: string;
                    booking_deposit?: boolean;
                    booking_texts?: Json | null;
                    category_id?: string | null;
                    cover_image_path?: string | null;
                    created_at?: string;
                    currency?: string;
                    day_of_week?: number | null;
                    delivery_mode?: string;
                    deposit_percent?: number | null;
                    duration_mins?: number | null;
                    early_price_per_class_minor?: number | null;
                    end_time?: string | null;
                    id?: string;
                    is_public?: boolean;
                    location?: string | null;
                    max_age?: number | null;
                    max_capacity?: number;
                    min_age?: number | null;
                    min_price_per_class_minor?: number | null;
                    name: string;
                    offering_type?: string;
                    online_booking?: boolean;
                    photos_included?: number;
                    price_display?: string;
                    price_minor?: number;
                    price_per_class_minor?: number | null;
                    quote_request?: boolean | null;
                    release_unpaid?: boolean;
                    renewal_policy?: string;
                    season_id?: string | null;
                    setup_fee_minor?: number;
                    staff_id?: string | null;
                    start_time?: string | null;
                    status?: string;
                    tenant_id: string;
                    updated_at?: string;
                    video_link?: string | null;
                    waiver_required?: boolean;
                };
                Update: {
                    billing_interval?: string | null;
                    billing_mode?: string;
                    booking_deposit?: boolean;
                    booking_texts?: Json | null;
                    category_id?: string | null;
                    cover_image_path?: string | null;
                    created_at?: string;
                    currency?: string;
                    day_of_week?: number | null;
                    delivery_mode?: string;
                    deposit_percent?: number | null;
                    duration_mins?: number | null;
                    early_price_per_class_minor?: number | null;
                    end_time?: string | null;
                    id?: string;
                    is_public?: boolean;
                    location?: string | null;
                    max_age?: number | null;
                    max_capacity?: number;
                    min_age?: number | null;
                    min_price_per_class_minor?: number | null;
                    name?: string;
                    offering_type?: string;
                    online_booking?: boolean;
                    photos_included?: number;
                    price_display?: string;
                    price_minor?: number;
                    price_per_class_minor?: number | null;
                    quote_request?: boolean | null;
                    release_unpaid?: boolean;
                    renewal_policy?: string;
                    season_id?: string | null;
                    setup_fee_minor?: number;
                    staff_id?: string | null;
                    start_time?: string | null;
                    status?: string;
                    tenant_id?: string;
                    updated_at?: string;
                    video_link?: string | null;
                    waiver_required?: boolean;
                };
                Relationships: [
                    {
                        foreignKeyName: "offerings_category_id_fkey";
                        columns: ["category_id"];
                        isOneToOne: false;
                        referencedRelation: "categories";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "offerings_season_id_fkey";
                        columns: ["season_id"];
                        isOneToOne: false;
                        referencedRelation: "seasons";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "offerings_staff_id_fkey";
                        columns: ["staff_id"];
                        isOneToOne: false;
                        referencedRelation: "staff";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "offerings_staff_id_fkey";
                        columns: ["staff_id"];
                        isOneToOne: false;
                        referencedRelation: "staff_names";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "offerings_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            osek_patur_years: {
                Row: {
                    elsewhere_minor: number;
                    hidden_step: string | null;
                    tenant_id: string;
                    year: number;
                };
                Insert: {
                    elsewhere_minor?: number;
                    hidden_step?: string | null;
                    tenant_id: string;
                    year: number;
                };
                Update: {
                    elsewhere_minor?: number;
                    hidden_step?: string | null;
                    tenant_id?: string;
                    year?: number;
                };
                Relationships: [
                    {
                        foreignKeyName: "osek_patur_years_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            otp_codes: {
                Row: {
                    code: string;
                    created_at: string;
                    email: string;
                    expires_at: string;
                    id: string;
                    message_id: string;
                    verified: boolean;
                    verified_at: string | null;
                };
                Insert: {
                    code: string;
                    created_at?: string;
                    email: string;
                    expires_at: string;
                    id?: string;
                    message_id: string;
                    verified?: boolean;
                    verified_at?: string | null;
                };
                Update: {
                    code?: string;
                    created_at?: string;
                    email?: string;
                    expires_at?: string;
                    id?: string;
                    message_id?: string;
                    verified?: boolean;
                    verified_at?: string | null;
                };
                Relationships: [];
            };
            own_columns: {
                Row: {
                    created_at: string;
                    hidden: boolean;
                    id: string;
                    kind: string;
                    name: string;
                    private: boolean;
                    teachers_can_see: boolean;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    created_at?: string;
                    hidden?: boolean;
                    id?: string;
                    kind?: string;
                    name: string;
                    private?: boolean;
                    teachers_can_see?: boolean;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    created_at?: string;
                    hidden?: boolean;
                    id?: string;
                    kind?: string;
                    name?: string;
                    private?: boolean;
                    teachers_can_see?: boolean;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "own_columns_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            payment_document_access_log: {
                Row: {
                    accessed_at: string;
                    accessed_by: string | null;
                    action: string;
                    id: number;
                    payment_id: string;
                };
                Insert: {
                    accessed_at?: string;
                    accessed_by?: string | null;
                    action?: string;
                    id?: number;
                    payment_id: string;
                };
                Update: {
                    accessed_at?: string;
                    accessed_by?: string | null;
                    action?: string;
                    id?: number;
                    payment_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "payment_document_access_log_payment_id_fkey";
                        columns: ["payment_id"];
                        isOneToOne: false;
                        referencedRelation: "payments";
                        referencedColumns: ["id"];
                    }
                ];
            };
            payment_method_tokens: {
                Row: {
                    billing_account_id: string;
                    card_brand: string | null;
                    created_at: string;
                    exp_month: number | null;
                    exp_year: number | null;
                    id: string;
                    is_default: boolean;
                    last4: string | null;
                    provider: string;
                    provider_token: string;
                    revoked_at: string | null;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    billing_account_id: string;
                    card_brand?: string | null;
                    created_at?: string;
                    exp_month?: number | null;
                    exp_year?: number | null;
                    id?: string;
                    is_default?: boolean;
                    last4?: string | null;
                    provider: string;
                    provider_token: string;
                    revoked_at?: string | null;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    billing_account_id?: string;
                    card_brand?: string | null;
                    created_at?: string;
                    exp_month?: number | null;
                    exp_year?: number | null;
                    id?: string;
                    is_default?: boolean;
                    last4?: string | null;
                    provider?: string;
                    provider_token?: string;
                    revoked_at?: string | null;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "payment_method_tokens_billing_account_id_fkey";
                        columns: ["billing_account_id"];
                        isOneToOne: false;
                        referencedRelation: "billing_accounts";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "payment_method_tokens_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            payment_provider_token_cache: {
                Row: {
                    expires_at: string;
                    provider: string;
                    tenant_id: string;
                    token: string;
                    updated_at: string;
                };
                Insert: {
                    expires_at: string;
                    provider: string;
                    tenant_id: string;
                    token: string;
                    updated_at?: string;
                };
                Update: {
                    expires_at?: string;
                    provider?: string;
                    tenant_id?: string;
                    token?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "payment_provider_token_cache_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            payment_screenshots_to_match: {
                Row: {
                    excerpt: string | null;
                    from_email: string | null;
                    id: string;
                    proof_path: string;
                    received_at: string;
                    subject: string | null;
                    tenant_id: string;
                };
                Insert: {
                    excerpt?: string | null;
                    from_email?: string | null;
                    id?: string;
                    proof_path: string;
                    received_at?: string;
                    subject?: string | null;
                    tenant_id: string;
                };
                Update: {
                    excerpt?: string | null;
                    from_email?: string | null;
                    id?: string;
                    proof_path?: string;
                    received_at?: string;
                    subject?: string | null;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "payment_screenshots_to_match_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            payments: {
                Row: {
                    account_id: string | null;
                    allocation_number: string | null;
                    allocation_skip_reason: string | null;
                    allocation_status: string | null;
                    anonymised_at: string | null;
                    approved_by: string | null;
                    b2b_flag: boolean;
                    billing_account_id: string | null;
                    charge_type: string;
                    created_at: string;
                    created_by: string | null;
                    currency: string;
                    description: string | null;
                    document_comment: string | null;
                    document_copy_to_studio: boolean;
                    document_name: string | null;
                    document_pdf_path: string | null;
                    document_send_after_issue: boolean;
                    document_sent_at: string | null;
                    document_sent_via: string | null;
                    document_stored_at: string | null;
                    document_type: string | null;
                    engagement_id: string | null;
                    external_document_id: string | null;
                    external_document_number: string | null;
                    id: string;
                    invoice_issued_at: string | null;
                    invoice_url: string | null;
                    issued_document_kind: string | null;
                    job_payment_request_id: string | null;
                    legal_hold: boolean;
                    offering_id: string | null;
                    paid_at: string | null;
                    paid_for_period: string | null;
                    payer_reference: string | null;
                    payment_method: string | null;
                    payment_method_name: string | null;
                    period_due_minor: number | null;
                    person_id: string | null;
                    pretax_amount_minor: number;
                    provider: string;
                    provider_payment_ref: string | null;
                    provider_transaction_id: string | null;
                    provider_transaction_token: string | null;
                    receipt_later: boolean;
                    receipt_link_token: string | null;
                    record_request_key: string | null;
                    refund_amount_minor: number | null;
                    refunded_at: string | null;
                    refunds_payment_id: string | null;
                    retention_expires_at: string | null;
                    sale_document_kind: string | null;
                    status: string;
                    tenant_id: string;
                    total_amount_minor: number;
                    tranzila_auth_number: string | null;
                    tranzila_pr_id: string | null;
                    tranzila_reference_txn_id: string | null;
                    vat_amount_minor: number;
                    vat_rate: number;
                };
                Insert: {
                    account_id?: string | null;
                    allocation_number?: string | null;
                    allocation_skip_reason?: string | null;
                    allocation_status?: string | null;
                    anonymised_at?: string | null;
                    approved_by?: string | null;
                    b2b_flag?: boolean;
                    billing_account_id?: string | null;
                    charge_type?: string;
                    created_at?: string;
                    created_by?: string | null;
                    currency?: string;
                    description?: string | null;
                    document_comment?: string | null;
                    document_copy_to_studio?: boolean;
                    document_name?: string | null;
                    document_pdf_path?: string | null;
                    document_send_after_issue?: boolean;
                    document_sent_at?: string | null;
                    document_sent_via?: string | null;
                    document_stored_at?: string | null;
                    document_type?: string | null;
                    engagement_id?: string | null;
                    external_document_id?: string | null;
                    external_document_number?: string | null;
                    id?: string;
                    invoice_issued_at?: string | null;
                    invoice_url?: string | null;
                    issued_document_kind?: string | null;
                    job_payment_request_id?: string | null;
                    legal_hold?: boolean;
                    offering_id?: string | null;
                    paid_at?: string | null;
                    paid_for_period?: string | null;
                    payer_reference?: string | null;
                    payment_method?: string | null;
                    payment_method_name?: string | null;
                    period_due_minor?: number | null;
                    person_id?: string | null;
                    pretax_amount_minor: number;
                    provider?: string;
                    provider_payment_ref?: string | null;
                    provider_transaction_id?: string | null;
                    provider_transaction_token?: string | null;
                    receipt_later?: boolean;
                    receipt_link_token?: string | null;
                    record_request_key?: string | null;
                    refund_amount_minor?: number | null;
                    refunded_at?: string | null;
                    refunds_payment_id?: string | null;
                    retention_expires_at?: string | null;
                    sale_document_kind?: string | null;
                    status?: string;
                    tenant_id: string;
                    total_amount_minor: number;
                    tranzila_auth_number?: string | null;
                    tranzila_pr_id?: string | null;
                    tranzila_reference_txn_id?: string | null;
                    vat_amount_minor?: number;
                    vat_rate?: number;
                };
                Update: {
                    account_id?: string | null;
                    allocation_number?: string | null;
                    allocation_skip_reason?: string | null;
                    allocation_status?: string | null;
                    anonymised_at?: string | null;
                    approved_by?: string | null;
                    b2b_flag?: boolean;
                    billing_account_id?: string | null;
                    charge_type?: string;
                    created_at?: string;
                    created_by?: string | null;
                    currency?: string;
                    description?: string | null;
                    document_comment?: string | null;
                    document_copy_to_studio?: boolean;
                    document_name?: string | null;
                    document_pdf_path?: string | null;
                    document_send_after_issue?: boolean;
                    document_sent_at?: string | null;
                    document_sent_via?: string | null;
                    document_stored_at?: string | null;
                    document_type?: string | null;
                    engagement_id?: string | null;
                    external_document_id?: string | null;
                    external_document_number?: string | null;
                    id?: string;
                    invoice_issued_at?: string | null;
                    invoice_url?: string | null;
                    issued_document_kind?: string | null;
                    job_payment_request_id?: string | null;
                    legal_hold?: boolean;
                    offering_id?: string | null;
                    paid_at?: string | null;
                    paid_for_period?: string | null;
                    payer_reference?: string | null;
                    payment_method?: string | null;
                    payment_method_name?: string | null;
                    period_due_minor?: number | null;
                    person_id?: string | null;
                    pretax_amount_minor?: number;
                    provider?: string;
                    provider_payment_ref?: string | null;
                    provider_transaction_id?: string | null;
                    provider_transaction_token?: string | null;
                    receipt_later?: boolean;
                    receipt_link_token?: string | null;
                    record_request_key?: string | null;
                    refund_amount_minor?: number | null;
                    refunded_at?: string | null;
                    refunds_payment_id?: string | null;
                    retention_expires_at?: string | null;
                    sale_document_kind?: string | null;
                    status?: string;
                    tenant_id?: string;
                    total_amount_minor?: number;
                    tranzila_auth_number?: string | null;
                    tranzila_pr_id?: string | null;
                    tranzila_reference_txn_id?: string | null;
                    vat_amount_minor?: number;
                    vat_rate?: number;
                };
                Relationships: [
                    {
                        foreignKeyName: "payments_account_id_fkey";
                        columns: ["account_id"];
                        isOneToOne: false;
                        referencedRelation: "accounts";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "payments_approved_by_fkey";
                        columns: ["approved_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "payments_billing_account_id_fkey";
                        columns: ["billing_account_id"];
                        isOneToOne: false;
                        referencedRelation: "billing_accounts";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "payments_created_by_fkey";
                        columns: ["created_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "payments_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "payments_job_payment_request_id_fkey";
                        columns: ["job_payment_request_id"];
                        isOneToOne: false;
                        referencedRelation: "job_payment_requests";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "payments_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "payments_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "payments_refunds_payment_id_fkey";
                        columns: ["refunds_payment_id"];
                        isOneToOne: false;
                        referencedRelation: "payments";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "payments_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            people: {
                Row: {
                    account_id: string | null;
                    allergies: string | null;
                    came_from_channel: string | null;
                    came_from_source_id: string | null;
                    created_at: string;
                    date_of_birth: string | null;
                    email: string | null;
                    email_typed_by_client: boolean;
                    emergency_contact_name: string | null;
                    emergency_contact_phone: string | null;
                    id: string;
                    language: string | null;
                    media_consent: boolean;
                    medical_notes: string | null;
                    name: string;
                    no_receipts_or_sign_in: boolean;
                    photo_consent: boolean;
                    receipt_email_client: boolean | null;
                    receipt_language: string | null;
                    referred_by_name: string | null;
                    referred_by_person_id: string | null;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                    user_profile_id: string | null;
                    waiver_accepted_at: string | null;
                    waiver_version: string | null;
                };
                Insert: {
                    account_id?: string | null;
                    allergies?: string | null;
                    came_from_channel?: string | null;
                    came_from_source_id?: string | null;
                    created_at?: string;
                    date_of_birth?: string | null;
                    email?: string | null;
                    email_typed_by_client?: boolean;
                    emergency_contact_name?: string | null;
                    emergency_contact_phone?: string | null;
                    id?: string;
                    language?: string | null;
                    media_consent?: boolean;
                    medical_notes?: string | null;
                    name: string;
                    no_receipts_or_sign_in?: boolean;
                    photo_consent?: boolean;
                    receipt_email_client?: boolean | null;
                    receipt_language?: string | null;
                    referred_by_name?: string | null;
                    referred_by_person_id?: string | null;
                    status?: string;
                    tenant_id: string;
                    updated_at?: string;
                    user_profile_id?: string | null;
                    waiver_accepted_at?: string | null;
                    waiver_version?: string | null;
                };
                Update: {
                    account_id?: string | null;
                    allergies?: string | null;
                    came_from_channel?: string | null;
                    came_from_source_id?: string | null;
                    created_at?: string;
                    date_of_birth?: string | null;
                    email?: string | null;
                    email_typed_by_client?: boolean;
                    emergency_contact_name?: string | null;
                    emergency_contact_phone?: string | null;
                    id?: string;
                    language?: string | null;
                    media_consent?: boolean;
                    medical_notes?: string | null;
                    name?: string;
                    no_receipts_or_sign_in?: boolean;
                    photo_consent?: boolean;
                    receipt_email_client?: boolean | null;
                    receipt_language?: string | null;
                    referred_by_name?: string | null;
                    referred_by_person_id?: string | null;
                    status?: string;
                    tenant_id?: string;
                    updated_at?: string;
                    user_profile_id?: string | null;
                    waiver_accepted_at?: string | null;
                    waiver_version?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "fk_people_account";
                        columns: ["account_id"];
                        isOneToOne: false;
                        referencedRelation: "accounts";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "people_came_from_source_id_fkey";
                        columns: ["came_from_source_id"];
                        isOneToOne: false;
                        referencedRelation: "client_sources";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "people_referred_by_person_id_fkey";
                        columns: ["referred_by_person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "people_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "people_user_profile_id_fkey";
                        columns: ["user_profile_id"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    }
                ];
            };
            photo_shop_links: {
                Row: {
                    created_at: string;
                    created_by: string | null;
                    engagement_id: string;
                    expires_at: string;
                    id: string;
                    last_used_at: string | null;
                    tenant_id: string;
                    token_hash: string;
                };
                Insert: {
                    created_at?: string;
                    created_by?: string | null;
                    engagement_id: string;
                    expires_at: string;
                    id?: string;
                    last_used_at?: string | null;
                    tenant_id: string;
                    token_hash: string;
                };
                Update: {
                    created_at?: string;
                    created_by?: string | null;
                    engagement_id?: string;
                    expires_at?: string;
                    id?: string;
                    last_used_at?: string | null;
                    tenant_id?: string;
                    token_hash?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "photo_shop_links_created_by_fkey";
                        columns: ["created_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "photo_shop_links_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "photo_shop_links_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            platform_access_log: {
                Row: {
                    actor_id: string;
                    area: string;
                    at: string;
                    detail: string | null;
                    id: string;
                    kind: string;
                    record_id: string | null;
                    tenant_id: string;
                };
                Insert: {
                    actor_id: string;
                    area: string;
                    at?: string;
                    detail?: string | null;
                    id?: string;
                    kind: string;
                    record_id?: string | null;
                    tenant_id: string;
                };
                Update: {
                    actor_id?: string;
                    area?: string;
                    at?: string;
                    detail?: string | null;
                    id?: string;
                    kind?: string;
                    record_id?: string | null;
                    tenant_id?: string;
                };
                Relationships: [];
            };
            platform_billing_settings: {
                Row: {
                    charging_enabled: boolean;
                    id: boolean;
                    studio_copy_opened_at: string | null;
                    studio_deletion_from: string;
                    studio_deletion_on: boolean;
                    takbull_api_key_enc: string | null;
                    takbull_api_secret_enc: string | null;
                    takbull_child_package_id: string | null;
                    takbull_credentials_updated_at: string | null;
                    takbull_credentials_updated_by: string | null;
                    takbull_launched: boolean;
                    updated_at: string;
                };
                Insert: {
                    charging_enabled?: boolean;
                    id?: boolean;
                    studio_copy_opened_at?: string | null;
                    studio_deletion_from?: string;
                    studio_deletion_on?: boolean;
                    takbull_api_key_enc?: string | null;
                    takbull_api_secret_enc?: string | null;
                    takbull_child_package_id?: string | null;
                    takbull_credentials_updated_at?: string | null;
                    takbull_credentials_updated_by?: string | null;
                    takbull_launched?: boolean;
                    updated_at?: string;
                };
                Update: {
                    charging_enabled?: boolean;
                    id?: boolean;
                    studio_copy_opened_at?: string | null;
                    studio_deletion_from?: string;
                    studio_deletion_on?: boolean;
                    takbull_api_key_enc?: string | null;
                    takbull_api_secret_enc?: string | null;
                    takbull_child_package_id?: string | null;
                    takbull_credentials_updated_at?: string | null;
                    takbull_credentials_updated_by?: string | null;
                    takbull_launched?: boolean;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "platform_billing_settings_takbull_credentials_updated_by_fkey";
                        columns: ["takbull_credentials_updated_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    }
                ];
            };
            platform_bug_notices: {
                Row: {
                    confirmed_sent_at: string | null;
                    created_at: string;
                    feedback_id: string | null;
                    fix_seen_at: string | null;
                    fixed_sent_at: string | null;
                    id: string;
                    issue: number;
                    tenant_id: string;
                    text: Json;
                };
                Insert: {
                    confirmed_sent_at?: string | null;
                    created_at?: string;
                    feedback_id?: string | null;
                    fix_seen_at?: string | null;
                    fixed_sent_at?: string | null;
                    id?: string;
                    issue: number;
                    tenant_id: string;
                    text: Json;
                };
                Update: {
                    confirmed_sent_at?: string | null;
                    created_at?: string;
                    feedback_id?: string | null;
                    fix_seen_at?: string | null;
                    fixed_sent_at?: string | null;
                    id?: string;
                    issue?: number;
                    tenant_id?: string;
                    text?: Json;
                };
                Relationships: [
                    {
                        foreignKeyName: "platform_bug_notices_feedback_id_fkey";
                        columns: ["feedback_id"];
                        isOneToOne: false;
                        referencedRelation: "studio_feedback";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "platform_bug_notices_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            platform_card_checks: {
                Row: {
                    amount_agorot: number;
                    created_at: string;
                    id: string;
                    refund_attempts: number;
                    refund_error: string | null;
                    refund_status: string;
                    refunded_at: string | null;
                    status: string;
                    takbull_order_ref: string | null;
                    takbull_transaction_id: string | null;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    amount_agorot: number;
                    created_at?: string;
                    id?: string;
                    refund_attempts?: number;
                    refund_error?: string | null;
                    refund_status?: string;
                    refunded_at?: string | null;
                    status?: string;
                    takbull_order_ref?: string | null;
                    takbull_transaction_id?: string | null;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    amount_agorot?: number;
                    created_at?: string;
                    id?: string;
                    refund_attempts?: number;
                    refund_error?: string | null;
                    refund_status?: string;
                    refunded_at?: string | null;
                    status?: string;
                    takbull_order_ref?: string | null;
                    takbull_transaction_id?: string | null;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "platform_card_checks_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            platform_help_purchases: {
                Row: {
                    amount_agorot: number;
                    created_at: string;
                    error_message: string | null;
                    id: string;
                    live_price: boolean;
                    parts: string[];
                    status: string;
                    takbull_order_ref: string | null;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    amount_agorot: number;
                    created_at?: string;
                    error_message?: string | null;
                    id?: string;
                    live_price?: boolean;
                    parts: string[];
                    status?: string;
                    takbull_order_ref?: string | null;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    amount_agorot?: number;
                    created_at?: string;
                    error_message?: string | null;
                    id?: string;
                    live_price?: boolean;
                    parts?: string[];
                    status?: string;
                    takbull_order_ref?: string | null;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "platform_help_purchases_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            platform_hq_clients: {
                Row: {
                    created_at: string;
                    hq_person_id: string;
                    hq_tenant_id: string;
                    tenant_id: string;
                };
                Insert: {
                    created_at?: string;
                    hq_person_id: string;
                    hq_tenant_id: string;
                    tenant_id: string;
                };
                Update: {
                    created_at?: string;
                    hq_person_id?: string;
                    hq_tenant_id?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "platform_hq_clients_hq_person_id_fkey";
                        columns: ["hq_person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "platform_hq_clients_hq_tenant_id_fkey";
                        columns: ["hq_tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "platform_hq_clients_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            platform_hq_leads: {
                Row: {
                    created_at: string;
                    hq_tenant_id: string;
                    lead_id: string;
                    tenant_id: string;
                };
                Insert: {
                    created_at?: string;
                    hq_tenant_id: string;
                    lead_id: string;
                    tenant_id: string;
                };
                Update: {
                    created_at?: string;
                    hq_tenant_id?: string;
                    lead_id?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "platform_hq_leads_hq_tenant_id_fkey";
                        columns: ["hq_tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "platform_hq_leads_lead_id_fkey";
                        columns: ["lead_id"];
                        isOneToOne: false;
                        referencedRelation: "leads";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "platform_hq_leads_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            platform_owner_emails: {
                Row: {
                    added_at: string;
                    email: string;
                    note: string | null;
                };
                Insert: {
                    added_at?: string;
                    email: string;
                    note?: string | null;
                };
                Update: {
                    added_at?: string;
                    email?: string;
                    note?: string | null;
                };
                Relationships: [];
            };
            platform_payments: {
                Row: {
                    amount_agorot: number;
                    attempt: number;
                    billing_interval: string | null;
                    created_at: string;
                    document_url: string | null;
                    error_code: string | null;
                    error_message: string | null;
                    help_agorot: number;
                    help_parts: string[];
                    id: string;
                    joining_price_agorot: number | null;
                    live_price: boolean;
                    period_month: string;
                    period_start: string | null;
                    private_offer: boolean;
                    setup_agorot: number;
                    setup_call_agorot: number;
                    setup_call_payment_id: string | null;
                    status: string;
                    takbull_order_ref: string | null;
                    takbull_transaction_id: string | null;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    amount_agorot: number;
                    attempt?: number;
                    billing_interval?: string | null;
                    created_at?: string;
                    document_url?: string | null;
                    error_code?: string | null;
                    error_message?: string | null;
                    help_agorot?: number;
                    help_parts?: string[];
                    id?: string;
                    joining_price_agorot?: number | null;
                    live_price?: boolean;
                    period_month: string;
                    period_start?: string | null;
                    private_offer?: boolean;
                    setup_agorot?: number;
                    setup_call_agorot?: number;
                    setup_call_payment_id?: string | null;
                    status?: string;
                    takbull_order_ref?: string | null;
                    takbull_transaction_id?: string | null;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    amount_agorot?: number;
                    attempt?: number;
                    billing_interval?: string | null;
                    created_at?: string;
                    document_url?: string | null;
                    error_code?: string | null;
                    error_message?: string | null;
                    help_agorot?: number;
                    help_parts?: string[];
                    id?: string;
                    joining_price_agorot?: number | null;
                    live_price?: boolean;
                    period_month?: string;
                    period_start?: string | null;
                    private_offer?: boolean;
                    setup_agorot?: number;
                    setup_call_agorot?: number;
                    setup_call_payment_id?: string | null;
                    status?: string;
                    takbull_order_ref?: string | null;
                    takbull_transaction_id?: string | null;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "platform_payments_setup_call_payment_id_fkey";
                        columns: ["setup_call_payment_id"];
                        isOneToOne: false;
                        referencedRelation: "payments";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "platform_payments_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            platform_private_claims: {
                Row: {
                    claimed_at: string;
                    code_id: string;
                    held_until: string;
                    tenant_id: string;
                };
                Insert: {
                    claimed_at?: string;
                    code_id: string;
                    held_until: string;
                    tenant_id: string;
                };
                Update: {
                    claimed_at?: string;
                    code_id?: string;
                    held_until?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "platform_private_claims_code_id_fkey";
                        columns: ["code_id"];
                        isOneToOne: true;
                        referencedRelation: "platform_private_codes";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "platform_private_claims_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            platform_private_codes: {
                Row: {
                    code: string;
                    coupon_id: string | null;
                    created_at: string;
                    email: string;
                    ended_at: string | null;
                    free_until: string | null;
                    id: string;
                    invited_at: string | null;
                    last_day: string;
                    monthly_agorot: number;
                    step_agorot: number | null;
                    step_months: number | null;
                };
                Insert: {
                    code: string;
                    coupon_id?: string | null;
                    created_at?: string;
                    email: string;
                    ended_at?: string | null;
                    free_until?: string | null;
                    id?: string;
                    invited_at?: string | null;
                    last_day: string;
                    monthly_agorot: number;
                    step_agorot?: number | null;
                    step_months?: number | null;
                };
                Update: {
                    code?: string;
                    coupon_id?: string | null;
                    created_at?: string;
                    email?: string;
                    ended_at?: string | null;
                    free_until?: string | null;
                    id?: string;
                    invited_at?: string | null;
                    last_day?: string;
                    monthly_agorot?: number;
                    step_agorot?: number | null;
                    step_months?: number | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "platform_private_codes_coupon_id_fkey";
                        columns: ["coupon_id"];
                        isOneToOne: false;
                        referencedRelation: "class_discount_coupons";
                        referencedColumns: ["id"];
                    }
                ];
            };
            platform_private_offer: {
                Row: {
                    free_until: string | null;
                    monthly_agorot: number;
                    places: number;
                    singleton: boolean;
                    step_agorot: number | null;
                    step_months: number | null;
                    updated_at: string;
                };
                Insert: {
                    free_until?: string | null;
                    monthly_agorot: number;
                    places: number;
                    singleton?: boolean;
                    step_agorot?: number | null;
                    step_months?: number | null;
                    updated_at?: string;
                };
                Update: {
                    free_until?: string | null;
                    monthly_agorot?: number;
                    places?: number;
                    singleton?: boolean;
                    step_agorot?: number | null;
                    step_months?: number | null;
                    updated_at?: string;
                };
                Relationships: [];
            };
            platform_saved_email_sends: {
                Row: {
                    address: string;
                    attempts: number;
                    email_id: string;
                    id: string;
                    lang: string;
                    queued_at: string;
                    queued_by: string | null;
                    status: string;
                    tried_at: string | null;
                };
                Insert: {
                    address: string;
                    attempts?: number;
                    email_id: string;
                    id?: string;
                    lang: string;
                    queued_at?: string;
                    queued_by?: string | null;
                    status?: string;
                    tried_at?: string | null;
                };
                Update: {
                    address?: string;
                    attempts?: number;
                    email_id?: string;
                    id?: string;
                    lang?: string;
                    queued_at?: string;
                    queued_by?: string | null;
                    status?: string;
                    tried_at?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "platform_saved_email_sends_email_id_fkey";
                        columns: ["email_id"];
                        isOneToOne: false;
                        referencedRelation: "platform_saved_emails";
                        referencedColumns: ["id"];
                    }
                ];
            };
            platform_saved_emails: {
                Row: {
                    created_at: string;
                    id: string;
                    name: string;
                    updated_at: string;
                    words: Json;
                };
                Insert: {
                    created_at?: string;
                    id?: string;
                    name: string;
                    updated_at?: string;
                    words: Json;
                };
                Update: {
                    created_at?: string;
                    id?: string;
                    name?: string;
                    updated_at?: string;
                    words?: Json;
                };
                Relationships: [];
            };
            platform_setup_calls: {
                Row: {
                    chosen_at: string;
                    current: boolean;
                    offering_id: string;
                };
                Insert: {
                    chosen_at?: string;
                    current?: boolean;
                    offering_id: string;
                };
                Update: {
                    chosen_at?: string;
                    current?: boolean;
                    offering_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "platform_setup_calls_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: true;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    }
                ];
            };
            platform_setup_offers: {
                Row: {
                    accepted_at: string | null;
                    answered_at: string | null;
                    charge_amount_agorot: number | null;
                    charge_error: string | null;
                    charge_status: string;
                    chosen_part: string | null;
                    created_at: string;
                    email_sent_at: string | null;
                    expires_at: string | null;
                    first_payment_id: string | null;
                    id: string;
                    kind: string;
                    managed_alone: boolean | null;
                    offered_at: string;
                    paid_at: string | null;
                    price_agorot: number;
                    refund_agorot: number | null;
                    refund_attempts: number;
                    refund_error: string | null;
                    refund_status: string;
                    refunded_at: string | null;
                    status: string;
                    takbull_order_ref: string | null;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    accepted_at?: string | null;
                    answered_at?: string | null;
                    charge_amount_agorot?: number | null;
                    charge_error?: string | null;
                    charge_status?: string;
                    chosen_part?: string | null;
                    created_at?: string;
                    email_sent_at?: string | null;
                    expires_at?: string | null;
                    first_payment_id?: string | null;
                    id?: string;
                    kind: string;
                    managed_alone?: boolean | null;
                    offered_at?: string;
                    paid_at?: string | null;
                    price_agorot: number;
                    refund_agorot?: number | null;
                    refund_attempts?: number;
                    refund_error?: string | null;
                    refund_status?: string;
                    refunded_at?: string | null;
                    status: string;
                    takbull_order_ref?: string | null;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    accepted_at?: string | null;
                    answered_at?: string | null;
                    charge_amount_agorot?: number | null;
                    charge_error?: string | null;
                    charge_status?: string;
                    chosen_part?: string | null;
                    created_at?: string;
                    email_sent_at?: string | null;
                    expires_at?: string | null;
                    first_payment_id?: string | null;
                    id?: string;
                    kind?: string;
                    managed_alone?: boolean | null;
                    offered_at?: string;
                    paid_at?: string | null;
                    price_agorot?: number;
                    refund_agorot?: number | null;
                    refund_attempts?: number;
                    refund_error?: string | null;
                    refund_status?: string;
                    refunded_at?: string | null;
                    status?: string;
                    takbull_order_ref?: string | null;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "platform_setup_offers_first_payment_id_fkey";
                        columns: ["first_payment_id"];
                        isOneToOne: false;
                        referencedRelation: "platform_payments";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "platform_setup_offers_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            platform_setup_purchases: {
                Row: {
                    amount_agorot: number;
                    created_at: string;
                    error_message: string | null;
                    id: string;
                    live_price: boolean;
                    status: string;
                    takbull_order_ref: string | null;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    amount_agorot: number;
                    created_at?: string;
                    error_message?: string | null;
                    id?: string;
                    live_price?: boolean;
                    status?: string;
                    takbull_order_ref?: string | null;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    amount_agorot?: number;
                    created_at?: string;
                    error_message?: string | null;
                    id?: string;
                    live_price?: boolean;
                    status?: string;
                    takbull_order_ref?: string | null;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "platform_setup_purchases_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            platform_studio_email_sends: {
                Row: {
                    outcome: string;
                    sent_at: string;
                    tenant_id: string;
                    tip: string;
                };
                Insert: {
                    outcome?: string;
                    sent_at?: string;
                    tenant_id: string;
                    tip: string;
                };
                Update: {
                    outcome?: string;
                    sent_at?: string;
                    tenant_id?: string;
                    tip?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "platform_studio_email_sends_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            platform_studio_emails: {
                Row: {
                    enabled: boolean;
                    send_days: number;
                    send_hour: number;
                    tip: string;
                    updated_at: string;
                };
                Insert: {
                    enabled: boolean;
                    send_days: number;
                    send_hour: number;
                    tip: string;
                    updated_at?: string;
                };
                Update: {
                    enabled?: boolean;
                    send_days?: number;
                    send_hour?: number;
                    tip?: string;
                    updated_at?: string;
                };
                Relationships: [];
            };
            quote_lines: {
                Row: {
                    created_at: string;
                    description: string;
                    id: string;
                    is_optional: boolean;
                    is_selected: boolean;
                    line_total_minor: number | null;
                    offering_id: string | null;
                    qty: number;
                    quote_id: string;
                    sort_order: number;
                    tenant_id: string;
                    unit_price_minor: number;
                };
                Insert: {
                    created_at?: string;
                    description: string;
                    id?: string;
                    is_optional?: boolean;
                    is_selected?: boolean;
                    line_total_minor?: number | null;
                    offering_id?: string | null;
                    qty?: number;
                    quote_id: string;
                    sort_order?: number;
                    tenant_id: string;
                    unit_price_minor: number;
                };
                Update: {
                    created_at?: string;
                    description?: string;
                    id?: string;
                    is_optional?: boolean;
                    is_selected?: boolean;
                    line_total_minor?: number | null;
                    offering_id?: string | null;
                    qty?: number;
                    quote_id?: string;
                    sort_order?: number;
                    tenant_id?: string;
                    unit_price_minor?: number;
                };
                Relationships: [
                    {
                        foreignKeyName: "quote_lines_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "quote_lines_quote_id_fkey";
                        columns: ["quote_id"];
                        isOneToOne: false;
                        referencedRelation: "quotes";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "quote_lines_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            quotes: {
                Row: {
                    accepted_at: string | null;
                    accepted_result: Json | null;
                    account_id: string | null;
                    balance_max_installments: number;
                    balance_minor: number;
                    created_at: string;
                    created_by: string | null;
                    currency: string;
                    decline_reason: string | null;
                    declined_at: string | null;
                    deposit_minor: number;
                    deposit_percent: number;
                    engagement_id: string | null;
                    id: string;
                    lead_id: string | null;
                    notes: string | null;
                    optional_selected_minor: number;
                    public_token: string;
                    required_minor: number;
                    send_contract_on_accept: boolean;
                    sent_at: string | null;
                    sent_via: string | null;
                    shoot_date: string | null;
                    status: string;
                    tenant_id: string;
                    title: string | null;
                    total_minor: number;
                    updated_at: string;
                    valid_until: string | null;
                };
                Insert: {
                    accepted_at?: string | null;
                    accepted_result?: Json | null;
                    account_id?: string | null;
                    balance_max_installments?: number;
                    balance_minor?: number;
                    created_at?: string;
                    created_by?: string | null;
                    currency?: string;
                    decline_reason?: string | null;
                    declined_at?: string | null;
                    deposit_minor?: number;
                    deposit_percent?: number;
                    engagement_id?: string | null;
                    id?: string;
                    lead_id?: string | null;
                    notes?: string | null;
                    optional_selected_minor?: number;
                    public_token?: string;
                    required_minor?: number;
                    send_contract_on_accept?: boolean;
                    sent_at?: string | null;
                    sent_via?: string | null;
                    shoot_date?: string | null;
                    status?: string;
                    tenant_id: string;
                    title?: string | null;
                    total_minor?: number;
                    updated_at?: string;
                    valid_until?: string | null;
                };
                Update: {
                    accepted_at?: string | null;
                    accepted_result?: Json | null;
                    account_id?: string | null;
                    balance_max_installments?: number;
                    balance_minor?: number;
                    created_at?: string;
                    created_by?: string | null;
                    currency?: string;
                    decline_reason?: string | null;
                    declined_at?: string | null;
                    deposit_minor?: number;
                    deposit_percent?: number;
                    engagement_id?: string | null;
                    id?: string;
                    lead_id?: string | null;
                    notes?: string | null;
                    optional_selected_minor?: number;
                    public_token?: string;
                    required_minor?: number;
                    send_contract_on_accept?: boolean;
                    sent_at?: string | null;
                    sent_via?: string | null;
                    shoot_date?: string | null;
                    status?: string;
                    tenant_id?: string;
                    title?: string | null;
                    total_minor?: number;
                    updated_at?: string;
                    valid_until?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "quotes_account_id_fkey";
                        columns: ["account_id"];
                        isOneToOne: false;
                        referencedRelation: "accounts";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "quotes_created_by_fkey";
                        columns: ["created_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "quotes_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "quotes_lead_id_fkey";
                        columns: ["lead_id"];
                        isOneToOne: false;
                        referencedRelation: "leads";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "quotes_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            receipt_copies_held: {
                Row: {
                    attempts: number;
                    created_at: string;
                    document_number: string;
                    file_path: string;
                    id: string;
                    message_id: string;
                    reason: string;
                    tenant_id: string;
                };
                Insert: {
                    attempts?: number;
                    created_at?: string;
                    document_number: string;
                    file_path: string;
                    id?: string;
                    message_id: string;
                    reason: string;
                    tenant_id: string;
                };
                Update: {
                    attempts?: number;
                    created_at?: string;
                    document_number?: string;
                    file_path?: string;
                    id?: string;
                    message_id?: string;
                    reason?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "receipt_copies_held_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            receipt_copy_addresses: {
                Row: {
                    created_at: string;
                    forward_to: string | null;
                    tenant_id: string;
                    token: string;
                };
                Insert: {
                    created_at?: string;
                    forward_to?: string | null;
                    tenant_id: string;
                    token: string;
                };
                Update: {
                    created_at?: string;
                    forward_to?: string | null;
                    tenant_id?: string;
                    token?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "receipt_copy_addresses_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            refund_request_claims: {
                Row: {
                    by_hand: boolean;
                    created_at: string;
                    original_payment_id: string;
                    payment_id: string | null;
                    request_key: string;
                    state: string;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    by_hand?: boolean;
                    created_at?: string;
                    original_payment_id: string;
                    payment_id?: string | null;
                    request_key: string;
                    state?: string;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    by_hand?: boolean;
                    created_at?: string;
                    original_payment_id?: string;
                    payment_id?: string | null;
                    request_key?: string;
                    state?: string;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "refund_request_claims_original_payment_id_fkey";
                        columns: ["original_payment_id"];
                        isOneToOne: false;
                        referencedRelation: "payments";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "refund_request_claims_payment_id_fkey";
                        columns: ["payment_id"];
                        isOneToOne: false;
                        referencedRelation: "payments";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "refund_request_claims_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            requirement_overrides: {
                Row: {
                    admin_notes: string | null;
                    created_at: string;
                    id: string;
                    person_id: string;
                    request_reason: string | null;
                    requirement_template_id: string;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    admin_notes?: string | null;
                    created_at?: string;
                    id?: string;
                    person_id: string;
                    request_reason?: string | null;
                    requirement_template_id: string;
                    status?: string;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    admin_notes?: string | null;
                    created_at?: string;
                    id?: string;
                    person_id?: string;
                    request_reason?: string | null;
                    requirement_template_id?: string;
                    status?: string;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "requirement_overrides_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "requirement_overrides_requirement_template_id_fkey";
                        columns: ["requirement_template_id"];
                        isOneToOne: false;
                        referencedRelation: "requirement_templates";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "requirement_overrides_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            requirement_templates: {
                Row: {
                    config: Json;
                    created_at: string;
                    display_text: string | null;
                    id: string;
                    is_hard_block: boolean;
                    name: string;
                    requirement_type: string;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    config: Json;
                    created_at?: string;
                    display_text?: string | null;
                    id?: string;
                    is_hard_block?: boolean;
                    name: string;
                    requirement_type: string;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    config?: Json;
                    created_at?: string;
                    display_text?: string | null;
                    id?: string;
                    is_hard_block?: boolean;
                    name?: string;
                    requirement_type?: string;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "requirement_templates_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            scheduling_blocks: {
                Row: {
                    created_at: string;
                    created_by: string | null;
                    end_time: string;
                    id: string;
                    start_time: string;
                    summary: string;
                    tenant_id: string;
                };
                Insert: {
                    created_at?: string;
                    created_by?: string | null;
                    end_time: string;
                    id?: string;
                    start_time: string;
                    summary?: string;
                    tenant_id: string;
                };
                Update: {
                    created_at?: string;
                    created_by?: string | null;
                    end_time?: string;
                    id?: string;
                    start_time?: string;
                    summary?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "scheduling_blocks_created_by_fkey";
                        columns: ["created_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "scheduling_blocks_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            scheduling_holds: {
                Row: {
                    client_email: string | null;
                    client_name: string | null;
                    client_phone: string | null;
                    created_at: string;
                    ends_at: string;
                    engagement_id: string | null;
                    expires_at: string;
                    id: string;
                    offering_id: string;
                    released_at: string | null;
                    reminder_sent_at: string | null;
                    starts_at: string;
                    tenant_id: string;
                };
                Insert: {
                    client_email?: string | null;
                    client_name?: string | null;
                    client_phone?: string | null;
                    created_at?: string;
                    ends_at: string;
                    engagement_id?: string | null;
                    expires_at: string;
                    id?: string;
                    offering_id: string;
                    released_at?: string | null;
                    reminder_sent_at?: string | null;
                    starts_at: string;
                    tenant_id: string;
                };
                Update: {
                    client_email?: string | null;
                    client_name?: string | null;
                    client_phone?: string | null;
                    created_at?: string;
                    ends_at?: string;
                    engagement_id?: string | null;
                    expires_at?: string;
                    id?: string;
                    offering_id?: string;
                    released_at?: string | null;
                    reminder_sent_at?: string | null;
                    starts_at?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "scheduling_holds_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "scheduling_holds_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "scheduling_holds_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            seasons: {
                Row: {
                    created_at: string;
                    end_date: string;
                    id: string;
                    name: string;
                    start_date: string;
                    status: string;
                    tenant_id: string;
                };
                Insert: {
                    created_at?: string;
                    end_date: string;
                    id?: string;
                    name: string;
                    start_date: string;
                    status?: string;
                    tenant_id: string;
                };
                Update: {
                    created_at?: string;
                    end_date?: string;
                    id?: string;
                    name?: string;
                    start_date?: string;
                    status?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "seasons_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            service_credits: {
                Row: {
                    created_at: string;
                    credit_type: string;
                    expires_at: string | null;
                    id: string;
                    offering_id: string;
                    person_id: string;
                    sessions_remaining: number;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    created_at?: string;
                    credit_type?: string;
                    expires_at?: string | null;
                    id?: string;
                    offering_id: string;
                    person_id: string;
                    sessions_remaining?: number;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    created_at?: string;
                    credit_type?: string;
                    expires_at?: string | null;
                    id?: string;
                    offering_id?: string;
                    person_id?: string;
                    sessions_remaining?: number;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "service_credits_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "service_credits_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "service_credits_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            shop_order_lines: {
                Row: {
                    created_at: string;
                    id: string;
                    order_id: string;
                    position: number;
                    product_id: string | null;
                    product_name: string;
                    quantity: number;
                    tenant_id: string;
                    unit_price_minor: number;
                    variant_id: string | null;
                    variant_label: string;
                };
                Insert: {
                    created_at?: string;
                    id?: string;
                    order_id: string;
                    position?: number;
                    product_id?: string | null;
                    product_name: string;
                    quantity: number;
                    tenant_id: string;
                    unit_price_minor: number;
                    variant_id?: string | null;
                    variant_label: string;
                };
                Update: {
                    created_at?: string;
                    id?: string;
                    order_id?: string;
                    position?: number;
                    product_id?: string | null;
                    product_name?: string;
                    quantity?: number;
                    tenant_id?: string;
                    unit_price_minor?: number;
                    variant_id?: string | null;
                    variant_label?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "shop_order_lines_order_id_fkey";
                        columns: ["order_id"];
                        isOneToOne: false;
                        referencedRelation: "shop_orders";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "shop_order_lines_product_id_fkey";
                        columns: ["product_id"];
                        isOneToOne: false;
                        referencedRelation: "shop_products";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "shop_order_lines_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "shop_order_lines_variant_id_fkey";
                        columns: ["variant_id"];
                        isOneToOne: false;
                        referencedRelation: "shop_product_variants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            shop_orders: {
                Row: {
                    cancelled_at: string | null;
                    collected_at: string | null;
                    contact_email: string | null;
                    contact_name: string | null;
                    contact_phone: string | null;
                    created_at: string;
                    currency: string;
                    engagement_id: string;
                    guest: boolean;
                    holds_stock: boolean;
                    id: string;
                    ordered_by: string | null;
                    paid_at: string | null;
                    pay_by_cash: boolean;
                    person_id: string;
                    ready_at: string | null;
                    refunded_at: string | null;
                    status: string;
                    tenant_id: string;
                    total_minor: number;
                };
                Insert: {
                    cancelled_at?: string | null;
                    collected_at?: string | null;
                    contact_email?: string | null;
                    contact_name?: string | null;
                    contact_phone?: string | null;
                    created_at?: string;
                    currency?: string;
                    engagement_id: string;
                    guest?: boolean;
                    holds_stock?: boolean;
                    id?: string;
                    ordered_by?: string | null;
                    paid_at?: string | null;
                    pay_by_cash?: boolean;
                    person_id: string;
                    ready_at?: string | null;
                    refunded_at?: string | null;
                    status?: string;
                    tenant_id: string;
                    total_minor: number;
                };
                Update: {
                    cancelled_at?: string | null;
                    collected_at?: string | null;
                    contact_email?: string | null;
                    contact_name?: string | null;
                    contact_phone?: string | null;
                    created_at?: string;
                    currency?: string;
                    engagement_id?: string;
                    guest?: boolean;
                    holds_stock?: boolean;
                    id?: string;
                    ordered_by?: string | null;
                    paid_at?: string | null;
                    pay_by_cash?: boolean;
                    person_id?: string;
                    ready_at?: string | null;
                    refunded_at?: string | null;
                    status?: string;
                    tenant_id?: string;
                    total_minor?: number;
                };
                Relationships: [
                    {
                        foreignKeyName: "shop_orders_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "shop_orders_ordered_by_fkey";
                        columns: ["ordered_by"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "shop_orders_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "shop_orders_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            shop_product_variants: {
                Row: {
                    created_at: string;
                    id: string;
                    label: string;
                    position: number;
                    product_id: string;
                    stock: number | null;
                    tenant_id: string;
                };
                Insert: {
                    created_at?: string;
                    id?: string;
                    label: string;
                    position?: number;
                    product_id: string;
                    stock?: number | null;
                    tenant_id: string;
                };
                Update: {
                    created_at?: string;
                    id?: string;
                    label?: string;
                    position?: number;
                    product_id?: string;
                    stock?: number | null;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "shop_product_variants_product_id_fkey";
                        columns: ["product_id"];
                        isOneToOne: false;
                        referencedRelation: "shop_products";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "shop_product_variants_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            shop_products: {
                Row: {
                    active: boolean;
                    created_at: string;
                    currency: string;
                    description: string | null;
                    id: string;
                    image_path: string | null;
                    name: string;
                    position: number;
                    price_minor: number;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    active?: boolean;
                    created_at?: string;
                    currency?: string;
                    description?: string | null;
                    id?: string;
                    image_path?: string | null;
                    name: string;
                    position?: number;
                    price_minor: number;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    active?: boolean;
                    created_at?: string;
                    currency?: string;
                    description?: string | null;
                    id?: string;
                    image_path?: string | null;
                    name?: string;
                    position?: number;
                    price_minor?: number;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "shop_products_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            site_bar_clicks: {
                Row: {
                    clicks: number;
                    day: string;
                    key: string;
                    lang: string;
                    page: string;
                    version: number;
                };
                Insert: {
                    clicks?: number;
                    day?: string;
                    key: string;
                    lang: string;
                    page?: string;
                    version: number;
                };
                Update: {
                    clicks?: number;
                    day?: string;
                    key?: string;
                    lang?: string;
                    page?: string;
                    version?: number;
                };
                Relationships: [];
            };
            site_settings: {
                Row: {
                    key: string;
                    lang: string;
                    updated_at: string;
                    value: Json;
                };
                Insert: {
                    key: string;
                    lang: string;
                    updated_at?: string;
                    value: Json;
                };
                Update: {
                    key?: string;
                    lang?: string;
                    updated_at?: string;
                    value?: Json;
                };
                Relationships: [];
            };
            staff: {
                Row: {
                    contract_type: string | null;
                    created_at: string;
                    email: string | null;
                    hourly_rate_minor: number | null;
                    id: string;
                    name: string;
                    phone: string | null;
                    tenant_id: string;
                    updated_at: string;
                    user_profile_id: string | null;
                };
                Insert: {
                    contract_type?: string | null;
                    created_at?: string;
                    email?: string | null;
                    hourly_rate_minor?: number | null;
                    id?: string;
                    name: string;
                    phone?: string | null;
                    tenant_id: string;
                    updated_at?: string;
                    user_profile_id?: string | null;
                };
                Update: {
                    contract_type?: string | null;
                    created_at?: string;
                    email?: string | null;
                    hourly_rate_minor?: number | null;
                    id?: string;
                    name?: string;
                    phone?: string | null;
                    tenant_id?: string;
                    updated_at?: string;
                    user_profile_id?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "staff_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "staff_user_profile_id_fkey";
                        columns: ["user_profile_id"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    }
                ];
            };
            studio_daily_stats: {
                Row: {
                    computed_at: string;
                    stat_date: string;
                    stats: Json;
                    tenant_id: string;
                };
                Insert: {
                    computed_at?: string;
                    stat_date: string;
                    stats: Json;
                    tenant_id: string;
                };
                Update: {
                    computed_at?: string;
                    stat_date?: string;
                    stats?: Json;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "studio_daily_stats_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            studio_deletion_keep: {
                Row: {
                    kept_at: string;
                    kept_by: string | null;
                    tenant_id: string;
                };
                Insert: {
                    kept_at?: string;
                    kept_by?: string | null;
                    tenant_id: string;
                };
                Update: {
                    kept_at?: string;
                    kept_by?: string | null;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "studio_deletion_keep_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            studio_deletion_steps: {
                Row: {
                    closed_at: string | null;
                    held: string | null;
                    held_told_at: string | null;
                    payment_checked_at: string | null;
                    sent: Json;
                    stopped_at: string;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    closed_at?: string | null;
                    held?: string | null;
                    held_told_at?: string | null;
                    payment_checked_at?: string | null;
                    sent?: Json;
                    stopped_at: string;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    closed_at?: string | null;
                    held?: string | null;
                    held_told_at?: string | null;
                    payment_checked_at?: string | null;
                    sent?: Json;
                    stopped_at?: string;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "studio_deletion_steps_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            studio_deletions: {
                Row: {
                    custom_domain_ids: string[];
                    deleted_at: string;
                    files_deleted_at: string | null;
                    files_to_delete: number;
                    reason: string;
                    rows_deleted: number;
                    stopped_at: string;
                    subdomain: string;
                    tenant_id: string;
                };
                Insert: {
                    custom_domain_ids?: string[];
                    deleted_at?: string;
                    files_deleted_at?: string | null;
                    files_to_delete: number;
                    reason: string;
                    rows_deleted: number;
                    stopped_at: string;
                    subdomain: string;
                    tenant_id: string;
                };
                Update: {
                    custom_domain_ids?: string[];
                    deleted_at?: string;
                    files_deleted_at?: string | null;
                    files_to_delete?: number;
                    reason?: string;
                    rows_deleted?: number;
                    stopped_at?: string;
                    subdomain?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "studio_deletions_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            studio_feedback: {
                Row: {
                    created_at: string;
                    help_answer: string | null;
                    help_answered_at: string | null;
                    help_fixed_note: string | null;
                    help_sent_at: string | null;
                    id: string;
                    idea_changes: Json;
                    idea_decided_at: string | null;
                    idea_draft_attempts: number;
                    idea_full_plan: string | null;
                    idea_language: string | null;
                    idea_live_at: string | null;
                    idea_owner_note: string | null;
                    idea_plan: Json | null;
                    idea_plan_sent_at: string | null;
                    idea_rounds: number;
                    idea_stage: string | null;
                    kind: string;
                    message: string;
                    route: string | null;
                    screenshot_path: string | null;
                    sent_by: string | null;
                    sentry_event_id: string | null;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    created_at?: string;
                    help_answer?: string | null;
                    help_answered_at?: string | null;
                    help_fixed_note?: string | null;
                    help_sent_at?: string | null;
                    id?: string;
                    idea_changes?: Json;
                    idea_decided_at?: string | null;
                    idea_draft_attempts?: number;
                    idea_full_plan?: string | null;
                    idea_language?: string | null;
                    idea_live_at?: string | null;
                    idea_owner_note?: string | null;
                    idea_plan?: Json | null;
                    idea_plan_sent_at?: string | null;
                    idea_rounds?: number;
                    idea_stage?: string | null;
                    kind: string;
                    message: string;
                    route?: string | null;
                    screenshot_path?: string | null;
                    sent_by?: string | null;
                    sentry_event_id?: string | null;
                    status?: string;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    created_at?: string;
                    help_answer?: string | null;
                    help_answered_at?: string | null;
                    help_fixed_note?: string | null;
                    help_sent_at?: string | null;
                    id?: string;
                    idea_changes?: Json;
                    idea_decided_at?: string | null;
                    idea_draft_attempts?: number;
                    idea_full_plan?: string | null;
                    idea_language?: string | null;
                    idea_live_at?: string | null;
                    idea_owner_note?: string | null;
                    idea_plan?: Json | null;
                    idea_plan_sent_at?: string | null;
                    idea_rounds?: number;
                    idea_stage?: string | null;
                    kind?: string;
                    message?: string;
                    route?: string | null;
                    screenshot_path?: string | null;
                    sent_by?: string | null;
                    sentry_event_id?: string | null;
                    status?: string;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "studio_feedback_sent_by_fkey";
                        columns: ["sent_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "studio_feedback_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            studio_files: {
                Row: {
                    copy_checked: boolean;
                    copy_deleted_at: string | null;
                    copy_path: string;
                    copy_sha256: string;
                    delivered: boolean | null;
                    file_deleted_at: string | null;
                    id: string;
                    kind: string;
                    link_ends_at: string;
                    link_token_hash: string;
                    made_at: string;
                    manifest: Json;
                    password_enc: string;
                    sent_at: string | null;
                    sent_to: string[] | null;
                    stopped_at: string;
                    tenant_id: string;
                    zip_bytes: number;
                    zip_path: string;
                    zip_sha256: string;
                };
                Insert: {
                    copy_checked: boolean;
                    copy_deleted_at?: string | null;
                    copy_path: string;
                    copy_sha256: string;
                    delivered?: boolean | null;
                    file_deleted_at?: string | null;
                    id?: string;
                    kind: string;
                    link_ends_at: string;
                    link_token_hash: string;
                    made_at?: string;
                    manifest: Json;
                    password_enc: string;
                    sent_at?: string | null;
                    sent_to?: string[] | null;
                    stopped_at: string;
                    tenant_id: string;
                    zip_bytes: number;
                    zip_path: string;
                    zip_sha256: string;
                };
                Update: {
                    copy_checked?: boolean;
                    copy_deleted_at?: string | null;
                    copy_path?: string;
                    copy_sha256?: string;
                    delivered?: boolean | null;
                    file_deleted_at?: string | null;
                    id?: string;
                    kind?: string;
                    link_ends_at?: string;
                    link_token_hash?: string;
                    made_at?: string;
                    manifest?: Json;
                    password_enc?: string;
                    sent_at?: string | null;
                    sent_to?: string[] | null;
                    stopped_at?: string;
                    tenant_id?: string;
                    zip_bytes?: number;
                    zip_path?: string;
                    zip_sha256?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "studio_files_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            studio_files_events: {
                Row: {
                    at: string;
                    code_ends_at: string | null;
                    code_hash: string | null;
                    files_id: string;
                    id: number;
                    kind: string;
                };
                Insert: {
                    at?: string;
                    code_ends_at?: string | null;
                    code_hash?: string | null;
                    files_id: string;
                    id?: number;
                    kind: string;
                };
                Update: {
                    at?: string;
                    code_ends_at?: string | null;
                    code_hash?: string | null;
                    files_id?: string;
                    id?: number;
                    kind?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "studio_files_events_files_id_fkey";
                        columns: ["files_id"];
                        isOneToOne: false;
                        referencedRelation: "studio_files";
                        referencedColumns: ["id"];
                    }
                ];
            };
            studio_subscriptions: {
                Row: {
                    billing_interval: string;
                    cancel_at_period_end: boolean;
                    card_expiry: string | null;
                    card_last4: string | null;
                    card_saved_at: string | null;
                    card_token_enc: string | null;
                    created_at: string;
                    failed_attempts: number;
                    founder: boolean;
                    founder_price_ask: boolean;
                    free_until: string | null;
                    help_parts: string[];
                    joining_price_until: string | null;
                    last_failed_at: string | null;
                    monthly_amount_agorot: number | null;
                    next_charge_on: string | null;
                    next_price_agorot: number | null;
                    next_price_ask: boolean;
                    next_price_months: number | null;
                    next_price_resend: boolean;
                    next_price_set: boolean;
                    next_price_told_for: string | null;
                    owner_asked_for: string | null;
                    paid_through: string | null;
                    pending_interval: string | null;
                    renewal_reminder_for: string | null;
                    setup_included: boolean;
                    shown_step_agorot: number | null;
                    shown_step_months: number | null;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    billing_interval?: string;
                    cancel_at_period_end?: boolean;
                    card_expiry?: string | null;
                    card_last4?: string | null;
                    card_saved_at?: string | null;
                    card_token_enc?: string | null;
                    created_at?: string;
                    failed_attempts?: number;
                    founder?: boolean;
                    founder_price_ask?: boolean;
                    free_until?: string | null;
                    help_parts?: string[];
                    joining_price_until?: string | null;
                    last_failed_at?: string | null;
                    monthly_amount_agorot?: number | null;
                    next_charge_on?: string | null;
                    next_price_agorot?: number | null;
                    next_price_ask?: boolean;
                    next_price_months?: number | null;
                    next_price_resend?: boolean;
                    next_price_set?: boolean;
                    next_price_told_for?: string | null;
                    owner_asked_for?: string | null;
                    paid_through?: string | null;
                    pending_interval?: string | null;
                    renewal_reminder_for?: string | null;
                    setup_included?: boolean;
                    shown_step_agorot?: number | null;
                    shown_step_months?: number | null;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    billing_interval?: string;
                    cancel_at_period_end?: boolean;
                    card_expiry?: string | null;
                    card_last4?: string | null;
                    card_saved_at?: string | null;
                    card_token_enc?: string | null;
                    created_at?: string;
                    failed_attempts?: number;
                    founder?: boolean;
                    founder_price_ask?: boolean;
                    free_until?: string | null;
                    help_parts?: string[];
                    joining_price_until?: string | null;
                    last_failed_at?: string | null;
                    monthly_amount_agorot?: number | null;
                    next_charge_on?: string | null;
                    next_price_agorot?: number | null;
                    next_price_ask?: boolean;
                    next_price_months?: number | null;
                    next_price_resend?: boolean;
                    next_price_set?: boolean;
                    next_price_told_for?: string | null;
                    owner_asked_for?: string | null;
                    paid_through?: string | null;
                    pending_interval?: string | null;
                    renewal_reminder_for?: string | null;
                    setup_included?: boolean;
                    shown_step_agorot?: number | null;
                    shown_step_months?: number | null;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "studio_subscriptions_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            takbull_orders: {
                Row: {
                    charge_key: string | null;
                    created_at: string;
                    metadata: Json;
                    paid_amount_minor: number | null;
                    paid_at: string | null;
                    paid_for_period: string | null;
                    paid_order_ref: string | null;
                    payment_id: string;
                    save_card: boolean;
                    tenant_id: string;
                    uniq_id: string | null;
                };
                Insert: {
                    charge_key?: string | null;
                    created_at?: string;
                    metadata: Json;
                    paid_amount_minor?: number | null;
                    paid_at?: string | null;
                    paid_for_period?: string | null;
                    paid_order_ref?: string | null;
                    payment_id: string;
                    save_card?: boolean;
                    tenant_id: string;
                    uniq_id?: string | null;
                };
                Update: {
                    charge_key?: string | null;
                    created_at?: string;
                    metadata?: Json;
                    paid_amount_minor?: number | null;
                    paid_at?: string | null;
                    paid_for_period?: string | null;
                    paid_order_ref?: string | null;
                    payment_id?: string;
                    save_card?: boolean;
                    tenant_id?: string;
                    uniq_id?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "takbull_orders_payment_id_fkey";
                        columns: ["payment_id"];
                        isOneToOne: true;
                        referencedRelation: "payments";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "takbull_orders_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            tenant_automatic_emails: {
                Row: {
                    email_key: string;
                    enabled: boolean;
                    month_days: number[] | null;
                    tenant_id: string;
                    updated_at: string;
                    updated_by: string | null;
                };
                Insert: {
                    email_key: string;
                    enabled: boolean;
                    month_days?: number[] | null;
                    tenant_id: string;
                    updated_at?: string;
                    updated_by?: string | null;
                };
                Update: {
                    email_key?: string;
                    enabled?: boolean;
                    month_days?: number[] | null;
                    tenant_id?: string;
                    updated_at?: string;
                    updated_by?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "tenant_automatic_emails_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "tenant_automatic_emails_updated_by_fkey";
                        columns: ["updated_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    }
                ];
            };
            tenant_class_card_settings: {
                Row: {
                    cancel_cutoff_hours: number;
                    enabled: boolean;
                    extension_months: number;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    cancel_cutoff_hours?: number;
                    enabled?: boolean;
                    extension_months?: number;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    cancel_cutoff_hours?: number;
                    enabled?: boolean;
                    extension_months?: number;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "tenant_class_card_settings_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            tenant_custom_domains: {
                Row: {
                    activated_at: string | null;
                    auto_check_until: string | null;
                    cf_hostname_id: string | null;
                    created_at: string;
                    delete_after: string | null;
                    dns_records: Json;
                    error_code: string | null;
                    hostname: string;
                    id: string;
                    last_checked_at: string | null;
                    managed_by: string;
                    removed_at: string | null;
                    requested_by: string | null;
                    ssl_status: string | null;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    activated_at?: string | null;
                    auto_check_until?: string | null;
                    cf_hostname_id?: string | null;
                    created_at?: string;
                    delete_after?: string | null;
                    dns_records?: Json;
                    error_code?: string | null;
                    hostname: string;
                    id?: string;
                    last_checked_at?: string | null;
                    managed_by?: string;
                    removed_at?: string | null;
                    requested_by?: string | null;
                    ssl_status?: string | null;
                    status?: string;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    activated_at?: string | null;
                    auto_check_until?: string | null;
                    cf_hostname_id?: string | null;
                    created_at?: string;
                    delete_after?: string | null;
                    dns_records?: Json;
                    error_code?: string | null;
                    hostname?: string;
                    id?: string;
                    last_checked_at?: string | null;
                    managed_by?: string;
                    removed_at?: string | null;
                    requested_by?: string | null;
                    ssl_status?: string | null;
                    status?: string;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "tenant_custom_domains_requested_by_fkey";
                        columns: ["requested_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "tenant_custom_domains_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            tenant_email_customizations: {
                Row: {
                    created_at: string;
                    id: string;
                    language: string;
                    overrides: Json;
                    template_name: string;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    created_at?: string;
                    id?: string;
                    language: string;
                    overrides: Json;
                    template_name: string;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    created_at?: string;
                    id?: string;
                    language?: string;
                    overrides?: Json;
                    template_name?: string;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "tenant_email_customizations_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            tenant_feature_optouts: {
                Row: {
                    created_at: string;
                    created_by: string | null;
                    feature_key: string;
                    tenant_id: string;
                };
                Insert: {
                    created_at?: string;
                    created_by?: string | null;
                    feature_key: string;
                    tenant_id: string;
                };
                Update: {
                    created_at?: string;
                    created_by?: string | null;
                    feature_key?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "tenant_feature_optouts_feature_key_fkey";
                        columns: ["feature_key"];
                        isOneToOne: false;
                        referencedRelation: "feature_definitions";
                        referencedColumns: ["key"];
                    },
                    {
                        foreignKeyName: "tenant_feature_optouts_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            tenant_feature_overrides: {
                Row: {
                    created_at: string;
                    feature_key: string;
                    is_enabled: boolean;
                    note: string | null;
                    set_by: string;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    created_at?: string;
                    feature_key: string;
                    is_enabled?: boolean;
                    note?: string | null;
                    set_by?: string;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    created_at?: string;
                    feature_key?: string;
                    is_enabled?: boolean;
                    note?: string | null;
                    set_by?: string;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "tenant_feature_overrides_feature_key_fkey";
                        columns: ["feature_key"];
                        isOneToOne: false;
                        referencedRelation: "feature_definitions";
                        referencedColumns: ["key"];
                    },
                    {
                        foreignKeyName: "tenant_feature_overrides_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            tenant_health_fund_settings: {
                Row: {
                    apps: string[];
                    enabled: boolean;
                    rates_minor: Json;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    apps?: string[];
                    enabled?: boolean;
                    rates_minor?: Json;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    apps?: string[];
                    enabled?: boolean;
                    rates_minor?: Json;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "tenant_health_fund_settings_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            tenant_legal_documents: {
                Row: {
                    content: string | null;
                    document: string;
                    file_name: string | null;
                    id: string;
                    kind: string;
                    language: string;
                    status: string;
                    storage_path: string | null;
                    tenant_id: string;
                    uploaded_at: string;
                    uploaded_by: string | null;
                };
                Insert: {
                    content?: string | null;
                    document: string;
                    file_name?: string | null;
                    id?: string;
                    kind: string;
                    language: string;
                    status?: string;
                    storage_path?: string | null;
                    tenant_id: string;
                    uploaded_at?: string;
                    uploaded_by?: string | null;
                };
                Update: {
                    content?: string | null;
                    document?: string;
                    file_name?: string | null;
                    id?: string;
                    kind?: string;
                    language?: string;
                    status?: string;
                    storage_path?: string | null;
                    tenant_id?: string;
                    uploaded_at?: string;
                    uploaded_by?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "tenant_legal_documents_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "tenant_legal_documents_uploaded_by_fkey";
                        columns: ["uploaded_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    }
                ];
            };
            tenant_notification_templates: {
                Row: {
                    approval_date: string | null;
                    approval_notes: string | null;
                    channel: string;
                    created_at: string;
                    email_template_id: string | null;
                    id: string;
                    status: string;
                    template_name: string;
                    tenant_id: string;
                    twilio_content_sid: string | null;
                    updated_at: string;
                    version: number;
                    voice_script_sid: string | null;
                };
                Insert: {
                    approval_date?: string | null;
                    approval_notes?: string | null;
                    channel: string;
                    created_at?: string;
                    email_template_id?: string | null;
                    id?: string;
                    status?: string;
                    template_name: string;
                    tenant_id: string;
                    twilio_content_sid?: string | null;
                    updated_at?: string;
                    version?: number;
                    voice_script_sid?: string | null;
                };
                Update: {
                    approval_date?: string | null;
                    approval_notes?: string | null;
                    channel?: string;
                    created_at?: string;
                    email_template_id?: string | null;
                    id?: string;
                    status?: string;
                    template_name?: string;
                    tenant_id?: string;
                    twilio_content_sid?: string | null;
                    updated_at?: string;
                    version?: number;
                    voice_script_sid?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "tenant_notification_templates_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            tenant_pay_ways: {
                Row: {
                    accepts_bank: boolean;
                    accepts_bit: boolean;
                    accepts_cash: boolean;
                    accepts_cheque: boolean;
                    accepts_own: boolean;
                    accepts_paypal: boolean;
                    bank_details: string | null;
                    bit_phone: string | null;
                    cash_instructions: string | null;
                    cheque_instructions: string | null;
                    own_ways: Json;
                    paypal_me: string | null;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    accepts_bank?: boolean;
                    accepts_bit?: boolean;
                    accepts_cash?: boolean;
                    accepts_cheque?: boolean;
                    accepts_own?: boolean;
                    accepts_paypal?: boolean;
                    bank_details?: string | null;
                    bit_phone?: string | null;
                    cash_instructions?: string | null;
                    cheque_instructions?: string | null;
                    own_ways?: Json;
                    paypal_me?: string | null;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    accepts_bank?: boolean;
                    accepts_bit?: boolean;
                    accepts_cash?: boolean;
                    accepts_cheque?: boolean;
                    accepts_own?: boolean;
                    accepts_paypal?: boolean;
                    bank_details?: string | null;
                    bit_phone?: string | null;
                    cash_instructions?: string | null;
                    cheque_instructions?: string | null;
                    own_ways?: Json;
                    paypal_me?: string | null;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "tenant_pay_ways_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            tenant_photo_products: {
                Row: {
                    active: boolean;
                    created_at: string;
                    id: string;
                    name_en: string;
                    name_he: string;
                    position: number;
                    price_minor: number;
                    size_label: string | null;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    active?: boolean;
                    created_at?: string;
                    id?: string;
                    name_en: string;
                    name_he: string;
                    position?: number;
                    price_minor: number;
                    size_label?: string | null;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    active?: boolean;
                    created_at?: string;
                    id?: string;
                    name_en?: string;
                    name_he?: string;
                    position?: number;
                    price_minor?: number;
                    size_label?: string | null;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "tenant_photo_products_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            tenant_photo_shop_settings: {
                Row: {
                    accepts_bank: boolean;
                    accepts_bit: boolean;
                    accepts_cash: boolean;
                    accepts_cheque: boolean;
                    all_photos_price_minor: number | null;
                    bank_details: string | null;
                    bit_phone: string | null;
                    card_payments: boolean;
                    cash_instructions: string | null;
                    cheque_instructions: string | null;
                    email_signature: string | null;
                    gallery_open_days: number;
                    price_per_photo_minor: number | null;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    accepts_bank?: boolean;
                    accepts_bit?: boolean;
                    accepts_cash?: boolean;
                    accepts_cheque?: boolean;
                    all_photos_price_minor?: number | null;
                    bank_details?: string | null;
                    bit_phone?: string | null;
                    card_payments?: boolean;
                    cash_instructions?: string | null;
                    cheque_instructions?: string | null;
                    email_signature?: string | null;
                    gallery_open_days?: number;
                    price_per_photo_minor?: number | null;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    accepts_bank?: boolean;
                    accepts_bit?: boolean;
                    accepts_cash?: boolean;
                    accepts_cheque?: boolean;
                    all_photos_price_minor?: number | null;
                    bank_details?: string | null;
                    bit_phone?: string | null;
                    card_payments?: boolean;
                    cash_instructions?: string | null;
                    cheque_instructions?: string | null;
                    email_signature?: string | null;
                    gallery_open_days?: number;
                    price_per_photo_minor?: number | null;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "tenant_photo_shop_settings_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            tenant_scheduling_hours: {
                Row: {
                    created_at: string;
                    day_of_week: number;
                    end_time: string;
                    id: string;
                    is_active: boolean;
                    start_time: string;
                    tenant_id: string;
                };
                Insert: {
                    created_at?: string;
                    day_of_week: number;
                    end_time: string;
                    id?: string;
                    is_active?: boolean;
                    start_time: string;
                    tenant_id: string;
                };
                Update: {
                    created_at?: string;
                    day_of_week?: number;
                    end_time?: string;
                    id?: string;
                    is_active?: boolean;
                    start_time?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "tenant_scheduling_hours_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            tenant_scheduling_settings: {
                Row: {
                    advance_notice_hrs: number;
                    bookable_from: string | null;
                    bookable_until: string | null;
                    booking_window_days: number;
                    buffer_mins: number;
                    expiry_reminder_mins: number | null;
                    hold_expiry_mins: number;
                    is_booking_enabled: boolean;
                    keep_next_free: boolean;
                    late_cancel_hours: number;
                    max_per_day: number | null;
                    refund_on_client_cancel: boolean;
                    retain_payment_on_penalty: boolean;
                    slot_duration_mins: number;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    advance_notice_hrs?: number;
                    bookable_from?: string | null;
                    bookable_until?: string | null;
                    booking_window_days?: number;
                    buffer_mins?: number;
                    expiry_reminder_mins?: number | null;
                    hold_expiry_mins?: number;
                    is_booking_enabled?: boolean;
                    keep_next_free?: boolean;
                    late_cancel_hours?: number;
                    max_per_day?: number | null;
                    refund_on_client_cancel?: boolean;
                    retain_payment_on_penalty?: boolean;
                    slot_duration_mins?: number;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    advance_notice_hrs?: number;
                    bookable_from?: string | null;
                    bookable_until?: string | null;
                    booking_window_days?: number;
                    buffer_mins?: number;
                    expiry_reminder_mins?: number | null;
                    hold_expiry_mins?: number;
                    is_booking_enabled?: boolean;
                    keep_next_free?: boolean;
                    late_cancel_hours?: number;
                    max_per_day?: number | null;
                    refund_on_client_cancel?: boolean;
                    retain_payment_on_penalty?: boolean;
                    slot_duration_mins?: number;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "tenant_scheduling_settings_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            tenant_term_pricing: {
                Row: {
                    early_enrol_by: string | null;
                    early_until: string | null;
                    round_minor: number;
                    sibling_discount_pct: number;
                    sibling_from: number;
                    tenant_id: string;
                    trial_offering_id: string | null;
                    updated_at: string;
                    upfront_discount_pct: number;
                };
                Insert: {
                    early_enrol_by?: string | null;
                    early_until?: string | null;
                    round_minor?: number;
                    sibling_discount_pct?: number;
                    sibling_from?: number;
                    tenant_id: string;
                    trial_offering_id?: string | null;
                    updated_at?: string;
                    upfront_discount_pct?: number;
                };
                Update: {
                    early_enrol_by?: string | null;
                    early_until?: string | null;
                    round_minor?: number;
                    sibling_discount_pct?: number;
                    sibling_from?: number;
                    tenant_id?: string;
                    trial_offering_id?: string | null;
                    updated_at?: string;
                    upfront_discount_pct?: number;
                };
                Relationships: [
                    {
                        foreignKeyName: "tenant_term_pricing_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: true;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "tenant_term_pricing_trial_offering_id_fkey";
                        columns: ["trial_offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    }
                ];
            };
            tenants: {
                Row: {
                    accent_color: string;
                    accept_unreceipted_bit: boolean;
                    accessibility_statement_url: string | null;
                    assistant_studio_data: boolean;
                    billing_policy: Json;
                    bookings_close_at: string | null;
                    business_preset: string;
                    card_account_notice: string | null;
                    card_account_unpaid_since: string | null;
                    card_payments_declined_at: string | null;
                    card_payments_state: string | null;
                    celebrations: Json;
                    chrome_style: string;
                    class_reminders: Json;
                    client_booking: boolean;
                    contact_email: string;
                    country: string;
                    created_at: string;
                    currency: string;
                    custom_domain: string | null;
                    deleted_at: string | null;
                    early_features: boolean;
                    email_every_receipt: boolean;
                    email_texts: Json;
                    family_accounts: boolean;
                    font_pair: string | null;
                    from_email: string | null;
                    from_email_verified_at: string | null;
                    google_calendar_access_token_enc: string | null;
                    google_calendar_connected_at: string | null;
                    google_calendar_email: string | null;
                    google_calendar_id: string | null;
                    google_calendar_refresh_token_enc: string | null;
                    google_calendar_token_expires_at: string | null;
                    green_invoice_document_type: number;
                    health_declaration: boolean | null;
                    id: string;
                    invoice_license_number: string | null;
                    invoicing_account_id: string | null;
                    invoicing_api_key_enc: string | null;
                    invoicing_auth_checked_at: string | null;
                    invoicing_auth_valid_until: string | null;
                    invoicing_credentials_updated_at: string | null;
                    invoicing_elsewhere: boolean;
                    invoicing_locked_to: string | null;
                    invoicing_provider: string;
                    invoicing_secret_enc: string | null;
                    labels: Json;
                    language_default: string;
                    lead_form: Json;
                    lead_thank_you: Json;
                    legal_pack_ack_drafts: string[];
                    legal_pack_acknowledged_at: string | null;
                    legal_pack_required: boolean;
                    legal_pages_published: boolean;
                    legal_profile: Json;
                    legal_profile_updated_at: string | null;
                    logo_autofix: boolean;
                    logo_dark_tone: Json | null;
                    logo_dark_url: string | null;
                    logo_tone: Json | null;
                    logo_url: string | null;
                    name: string;
                    offline_instructions_choice: string | null;
                    offline_payment_instructions: string | null;
                    onboarding_status: string;
                    osek_patur_emails: boolean;
                    pause_emails_sent: string[];
                    payment_flow: string;
                    payment_provider: string;
                    payment_provider_account_id: string | null;
                    payment_provider_public_key: string | null;
                    payment_provider_sandbox: boolean;
                    payment_provider_secret_enc: string | null;
                    payment_provider_updated_at: string | null;
                    payment_provider_webhook_enc: string | null;
                    phone_region: string;
                    phone_region_updated_at: string;
                    plan: Database["public"]["Enums"]["tenant_plan"];
                    primary_color: string;
                    privacy_policy_url: string | null;
                    receipt_comment_parts: string[];
                    receipt_email_client: boolean;
                    receipt_email_studio: boolean;
                    receipt_language: string | null;
                    receipt_make_now: boolean;
                    require_admin_mfa: boolean;
                    review_url: string | null;
                    separate_logins: boolean;
                    setup_first: string | null;
                    setup_skipped: string[] | null;
                    signup_from: string | null;
                    signup_source: string;
                    signup_trial_ends_at: string | null;
                    skin: string;
                    smugmug_access_secret_enc: string | null;
                    smugmug_access_token_enc: string | null;
                    smugmug_api_key_enc: string | null;
                    smugmug_api_secret_enc: string | null;
                    smugmug_connected_at: string | null;
                    smugmug_credentials_updated_at: string | null;
                    smugmug_oauth_pending_enc: string | null;
                    sports_fitness: boolean;
                    studio_tips: boolean;
                    sub_status: string;
                    subdomain: string;
                    takbull_account_opened_at: string | null;
                    takbull_account_opening_at: string | null;
                    takbull_api_key_enc: string | null;
                    takbull_api_secret_enc: string | null;
                    takbull_credentials_updated_at: string | null;
                    takbull_document_type: number;
                    takbull_merchant_id: string | null;
                    takes_cards: boolean;
                    teachers_own_classes_only: boolean;
                    teaches_classes: boolean;
                    terms_url: string | null;
                    tranzila_terminal_name: string | null;
                    trial_emails_sent: string[];
                    trial_ends_at: string | null;
                    updated_at: string;
                    vat_report_period: string;
                    vat_type: number;
                    waiver_link_secret_enc: string | null;
                    waiver_require_otp: boolean;
                    yesh_config: Json | null;
                    ypay_document_type: number;
                };
                Insert: {
                    accent_color?: string;
                    accept_unreceipted_bit?: boolean;
                    accessibility_statement_url?: string | null;
                    assistant_studio_data?: boolean;
                    billing_policy?: Json;
                    bookings_close_at?: string | null;
                    business_preset?: string;
                    card_account_notice?: string | null;
                    card_account_unpaid_since?: string | null;
                    card_payments_declined_at?: string | null;
                    card_payments_state?: string | null;
                    celebrations?: Json;
                    chrome_style?: string;
                    class_reminders?: Json;
                    client_booking?: boolean;
                    contact_email: string;
                    country?: string;
                    created_at?: string;
                    currency?: string;
                    custom_domain?: string | null;
                    deleted_at?: string | null;
                    early_features?: boolean;
                    email_every_receipt?: boolean;
                    email_texts?: Json;
                    family_accounts?: boolean;
                    font_pair?: string | null;
                    from_email?: string | null;
                    from_email_verified_at?: string | null;
                    google_calendar_access_token_enc?: string | null;
                    google_calendar_connected_at?: string | null;
                    google_calendar_email?: string | null;
                    google_calendar_id?: string | null;
                    google_calendar_refresh_token_enc?: string | null;
                    google_calendar_token_expires_at?: string | null;
                    green_invoice_document_type?: number;
                    health_declaration?: boolean | null;
                    id?: string;
                    invoice_license_number?: string | null;
                    invoicing_account_id?: string | null;
                    invoicing_api_key_enc?: string | null;
                    invoicing_auth_checked_at?: string | null;
                    invoicing_auth_valid_until?: string | null;
                    invoicing_credentials_updated_at?: string | null;
                    invoicing_elsewhere?: boolean;
                    invoicing_locked_to?: string | null;
                    invoicing_provider?: string;
                    invoicing_secret_enc?: string | null;
                    labels?: Json;
                    language_default?: string;
                    lead_form?: Json;
                    lead_thank_you?: Json;
                    legal_pack_ack_drafts?: string[];
                    legal_pack_acknowledged_at?: string | null;
                    legal_pack_required?: boolean;
                    legal_pages_published?: boolean;
                    legal_profile?: Json;
                    legal_profile_updated_at?: string | null;
                    logo_autofix?: boolean;
                    logo_dark_tone?: Json | null;
                    logo_dark_url?: string | null;
                    logo_tone?: Json | null;
                    logo_url?: string | null;
                    name: string;
                    offline_instructions_choice?: string | null;
                    offline_payment_instructions?: string | null;
                    onboarding_status?: string;
                    osek_patur_emails?: boolean;
                    pause_emails_sent?: string[];
                    payment_flow?: string;
                    payment_provider?: string;
                    payment_provider_account_id?: string | null;
                    payment_provider_public_key?: string | null;
                    payment_provider_sandbox?: boolean;
                    payment_provider_secret_enc?: string | null;
                    payment_provider_updated_at?: string | null;
                    payment_provider_webhook_enc?: string | null;
                    phone_region?: string;
                    phone_region_updated_at?: string;
                    plan?: Database["public"]["Enums"]["tenant_plan"];
                    primary_color?: string;
                    privacy_policy_url?: string | null;
                    receipt_comment_parts?: string[];
                    receipt_email_client?: boolean;
                    receipt_email_studio?: boolean;
                    receipt_language?: string | null;
                    receipt_make_now?: boolean;
                    require_admin_mfa?: boolean;
                    review_url?: string | null;
                    separate_logins?: boolean;
                    setup_first?: string | null;
                    setup_skipped?: string[] | null;
                    signup_from?: string | null;
                    signup_source?: string;
                    signup_trial_ends_at?: string | null;
                    skin?: string;
                    smugmug_access_secret_enc?: string | null;
                    smugmug_access_token_enc?: string | null;
                    smugmug_api_key_enc?: string | null;
                    smugmug_api_secret_enc?: string | null;
                    smugmug_connected_at?: string | null;
                    smugmug_credentials_updated_at?: string | null;
                    smugmug_oauth_pending_enc?: string | null;
                    sports_fitness?: boolean;
                    studio_tips?: boolean;
                    sub_status?: string;
                    subdomain: string;
                    takbull_account_opened_at?: string | null;
                    takbull_account_opening_at?: string | null;
                    takbull_api_key_enc?: string | null;
                    takbull_api_secret_enc?: string | null;
                    takbull_credentials_updated_at?: string | null;
                    takbull_document_type?: number;
                    takbull_merchant_id?: string | null;
                    takes_cards?: boolean;
                    teachers_own_classes_only?: boolean;
                    teaches_classes?: boolean;
                    terms_url?: string | null;
                    tranzila_terminal_name?: string | null;
                    trial_emails_sent?: string[];
                    trial_ends_at?: string | null;
                    updated_at?: string;
                    vat_report_period?: string;
                    vat_type?: number;
                    waiver_link_secret_enc?: string | null;
                    waiver_require_otp?: boolean;
                    yesh_config?: Json | null;
                    ypay_document_type?: number;
                };
                Update: {
                    accent_color?: string;
                    accept_unreceipted_bit?: boolean;
                    accessibility_statement_url?: string | null;
                    assistant_studio_data?: boolean;
                    billing_policy?: Json;
                    bookings_close_at?: string | null;
                    business_preset?: string;
                    card_account_notice?: string | null;
                    card_account_unpaid_since?: string | null;
                    card_payments_declined_at?: string | null;
                    card_payments_state?: string | null;
                    celebrations?: Json;
                    chrome_style?: string;
                    class_reminders?: Json;
                    client_booking?: boolean;
                    contact_email?: string;
                    country?: string;
                    created_at?: string;
                    currency?: string;
                    custom_domain?: string | null;
                    deleted_at?: string | null;
                    early_features?: boolean;
                    email_every_receipt?: boolean;
                    email_texts?: Json;
                    family_accounts?: boolean;
                    font_pair?: string | null;
                    from_email?: string | null;
                    from_email_verified_at?: string | null;
                    google_calendar_access_token_enc?: string | null;
                    google_calendar_connected_at?: string | null;
                    google_calendar_email?: string | null;
                    google_calendar_id?: string | null;
                    google_calendar_refresh_token_enc?: string | null;
                    google_calendar_token_expires_at?: string | null;
                    green_invoice_document_type?: number;
                    health_declaration?: boolean | null;
                    id?: string;
                    invoice_license_number?: string | null;
                    invoicing_account_id?: string | null;
                    invoicing_api_key_enc?: string | null;
                    invoicing_auth_checked_at?: string | null;
                    invoicing_auth_valid_until?: string | null;
                    invoicing_credentials_updated_at?: string | null;
                    invoicing_elsewhere?: boolean;
                    invoicing_locked_to?: string | null;
                    invoicing_provider?: string;
                    invoicing_secret_enc?: string | null;
                    labels?: Json;
                    language_default?: string;
                    lead_form?: Json;
                    lead_thank_you?: Json;
                    legal_pack_ack_drafts?: string[];
                    legal_pack_acknowledged_at?: string | null;
                    legal_pack_required?: boolean;
                    legal_pages_published?: boolean;
                    legal_profile?: Json;
                    legal_profile_updated_at?: string | null;
                    logo_autofix?: boolean;
                    logo_dark_tone?: Json | null;
                    logo_dark_url?: string | null;
                    logo_tone?: Json | null;
                    logo_url?: string | null;
                    name?: string;
                    offline_instructions_choice?: string | null;
                    offline_payment_instructions?: string | null;
                    onboarding_status?: string;
                    osek_patur_emails?: boolean;
                    pause_emails_sent?: string[];
                    payment_flow?: string;
                    payment_provider?: string;
                    payment_provider_account_id?: string | null;
                    payment_provider_public_key?: string | null;
                    payment_provider_sandbox?: boolean;
                    payment_provider_secret_enc?: string | null;
                    payment_provider_updated_at?: string | null;
                    payment_provider_webhook_enc?: string | null;
                    phone_region?: string;
                    phone_region_updated_at?: string;
                    plan?: Database["public"]["Enums"]["tenant_plan"];
                    primary_color?: string;
                    privacy_policy_url?: string | null;
                    receipt_comment_parts?: string[];
                    receipt_email_client?: boolean;
                    receipt_email_studio?: boolean;
                    receipt_language?: string | null;
                    receipt_make_now?: boolean;
                    require_admin_mfa?: boolean;
                    review_url?: string | null;
                    separate_logins?: boolean;
                    setup_first?: string | null;
                    setup_skipped?: string[] | null;
                    signup_from?: string | null;
                    signup_source?: string;
                    signup_trial_ends_at?: string | null;
                    skin?: string;
                    smugmug_access_secret_enc?: string | null;
                    smugmug_access_token_enc?: string | null;
                    smugmug_api_key_enc?: string | null;
                    smugmug_api_secret_enc?: string | null;
                    smugmug_connected_at?: string | null;
                    smugmug_credentials_updated_at?: string | null;
                    smugmug_oauth_pending_enc?: string | null;
                    sports_fitness?: boolean;
                    studio_tips?: boolean;
                    sub_status?: string;
                    subdomain?: string;
                    takbull_account_opened_at?: string | null;
                    takbull_account_opening_at?: string | null;
                    takbull_api_key_enc?: string | null;
                    takbull_api_secret_enc?: string | null;
                    takbull_credentials_updated_at?: string | null;
                    takbull_document_type?: number;
                    takbull_merchant_id?: string | null;
                    takes_cards?: boolean;
                    teachers_own_classes_only?: boolean;
                    teaches_classes?: boolean;
                    terms_url?: string | null;
                    tranzila_terminal_name?: string | null;
                    trial_emails_sent?: string[];
                    trial_ends_at?: string | null;
                    updated_at?: string;
                    vat_report_period?: string;
                    vat_type?: number;
                    waiver_link_secret_enc?: string | null;
                    waiver_require_otp?: boolean;
                    yesh_config?: Json | null;
                    ypay_document_type?: number;
                };
                Relationships: [
                    {
                        foreignKeyName: "tenants_skin_fkey";
                        columns: ["skin"];
                        isOneToOne: false;
                        referencedRelation: "verticals";
                        referencedColumns: ["id"];
                    }
                ];
            };
            upload_log: {
                Row: {
                    app_version: string | null;
                    batch_id: string | null;
                    browser: string | null;
                    error_code: string | null;
                    error_message: string | null;
                    file_size_kb: number | null;
                    file_type: string | null;
                    id: string;
                    kind: string;
                    last_step: string | null;
                    left_out: Json;
                    outcome: string;
                    route: string | null;
                    rows_left_out: number | null;
                    rows_saved: number | null;
                    rows_total: number | null;
                    saved_sheet_id: string | null;
                    shown_message: string | null;
                    started_at: string;
                    steps: Json;
                    tenant_id: string;
                    updated_at: string;
                    user_id: string | null;
                };
                Insert: {
                    app_version?: string | null;
                    batch_id?: string | null;
                    browser?: string | null;
                    error_code?: string | null;
                    error_message?: string | null;
                    file_size_kb?: number | null;
                    file_type?: string | null;
                    id: string;
                    kind: string;
                    last_step?: string | null;
                    left_out?: Json;
                    outcome?: string;
                    route?: string | null;
                    rows_left_out?: number | null;
                    rows_saved?: number | null;
                    rows_total?: number | null;
                    saved_sheet_id?: string | null;
                    shown_message?: string | null;
                    started_at?: string;
                    steps?: Json;
                    tenant_id: string;
                    updated_at?: string;
                    user_id?: string | null;
                };
                Update: {
                    app_version?: string | null;
                    batch_id?: string | null;
                    browser?: string | null;
                    error_code?: string | null;
                    error_message?: string | null;
                    file_size_kb?: number | null;
                    file_type?: string | null;
                    id?: string;
                    kind?: string;
                    last_step?: string | null;
                    left_out?: Json;
                    outcome?: string;
                    route?: string | null;
                    rows_left_out?: number | null;
                    rows_saved?: number | null;
                    rows_total?: number | null;
                    saved_sheet_id?: string | null;
                    shown_message?: string | null;
                    started_at?: string;
                    steps?: Json;
                    tenant_id?: string;
                    updated_at?: string;
                    user_id?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "upload_log_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "upload_log_user_id_fkey";
                        columns: ["user_id"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    }
                ];
            };
            user_profiles: {
                Row: {
                    country: string | null;
                    created_at: string;
                    email: string | null;
                    id: string;
                    is_platform_support: boolean;
                    language: string | null;
                    person_id: string | null;
                    role: string[];
                    tenant_id: string | null;
                    updated_at: string;
                };
                Insert: {
                    country?: string | null;
                    created_at?: string;
                    email?: string | null;
                    id: string;
                    is_platform_support?: boolean;
                    language?: string | null;
                    person_id?: string | null;
                    role?: string[];
                    tenant_id?: string | null;
                    updated_at?: string;
                };
                Update: {
                    country?: string | null;
                    created_at?: string;
                    email?: string | null;
                    id?: string;
                    is_platform_support?: boolean;
                    language?: string | null;
                    person_id?: string | null;
                    role?: string[];
                    tenant_id?: string | null;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "user_profiles_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            verification_attempts: {
                Row: {
                    attempt_count: number;
                    blocked_until: string | null;
                    channel: string;
                    contact_point: string;
                    created_at: string;
                    id: string;
                    last_attempt_at: string;
                    tenant_id: string;
                    updated_at: string;
                };
                Insert: {
                    attempt_count?: number;
                    blocked_until?: string | null;
                    channel: string;
                    contact_point: string;
                    created_at?: string;
                    id?: string;
                    last_attempt_at?: string;
                    tenant_id: string;
                    updated_at?: string;
                };
                Update: {
                    attempt_count?: number;
                    blocked_until?: string | null;
                    channel?: string;
                    contact_point?: string;
                    created_at?: string;
                    id?: string;
                    last_attempt_at?: string;
                    tenant_id?: string;
                    updated_at?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "verification_attempts_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            verticals: {
                Row: {
                    colours: Json;
                    created_at: string;
                    default_switches: Json;
                    display_name: string;
                    enquiry_presets: string[];
                    expense_categories: string[] | null;
                    hint_en: string;
                    hint_he: string;
                    id: string;
                    is_active: boolean;
                    label_overrides: Json;
                    legal_addon: string | null;
                    marketing_pages: string[];
                    name_en: string;
                    name_he: string;
                    plan_restriction: Database["public"]["Enums"]["tenant_plan"] | null;
                    sort_order: number;
                    status: string;
                    updated_at: string;
                };
                Insert: {
                    colours?: Json;
                    created_at?: string;
                    default_switches?: Json;
                    display_name: string;
                    enquiry_presets?: string[];
                    expense_categories?: string[] | null;
                    hint_en?: string;
                    hint_he?: string;
                    id: string;
                    is_active?: boolean;
                    label_overrides?: Json;
                    legal_addon?: string | null;
                    marketing_pages?: string[];
                    name_en: string;
                    name_he: string;
                    plan_restriction?: Database["public"]["Enums"]["tenant_plan"] | null;
                    sort_order?: number;
                    status?: string;
                    updated_at?: string;
                };
                Update: {
                    colours?: Json;
                    created_at?: string;
                    default_switches?: Json;
                    display_name?: string;
                    enquiry_presets?: string[];
                    expense_categories?: string[] | null;
                    hint_en?: string;
                    hint_he?: string;
                    id?: string;
                    is_active?: boolean;
                    label_overrides?: Json;
                    legal_addon?: string | null;
                    marketing_pages?: string[];
                    name_en?: string;
                    name_he?: string;
                    plan_restriction?: Database["public"]["Enums"]["tenant_plan"] | null;
                    sort_order?: number;
                    status?: string;
                    updated_at?: string;
                };
                Relationships: [];
            };
            waitlist: {
                Row: {
                    added_at: string;
                    id: string;
                    offering_id: string;
                    person_id: string;
                    tenant_id: string;
                };
                Insert: {
                    added_at?: string;
                    id?: string;
                    offering_id: string;
                    person_id: string;
                    tenant_id: string;
                };
                Update: {
                    added_at?: string;
                    id?: string;
                    offering_id?: string;
                    person_id?: string;
                    tenant_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "waitlist_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "waitlist_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "waitlist_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            waiver_events: {
                Row: {
                    actor_id: string | null;
                    created_at: string;
                    event_type: string;
                    id: string;
                    metadata: Json;
                    tenant_id: string;
                    waiver_evidence_id: string | null;
                };
                Insert: {
                    actor_id?: string | null;
                    created_at?: string;
                    event_type: string;
                    id?: string;
                    metadata?: Json;
                    tenant_id: string;
                    waiver_evidence_id?: string | null;
                };
                Update: {
                    actor_id?: string | null;
                    created_at?: string;
                    event_type?: string;
                    id?: string;
                    metadata?: Json;
                    tenant_id?: string;
                    waiver_evidence_id?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "waiver_events_actor_id_fkey";
                        columns: ["actor_id"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "waiver_events_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "waiver_events_waiver_evidence_id_fkey";
                        columns: ["waiver_evidence_id"];
                        isOneToOne: false;
                        referencedRelation: "waiver_evidence";
                        referencedColumns: ["id"];
                    }
                ];
            };
            waiver_evidence: {
                Row: {
                    accept_language: string | null;
                    account_member_id: string | null;
                    consent_template_id: string;
                    consent_version: number;
                    consent_version_hash: string;
                    created_at: string;
                    guardian_confirmed: boolean;
                    hmac_key_version: number;
                    id: string;
                    idempotency_key: string;
                    ip_address: unknown;
                    offering_id: string | null;
                    otp_verify_sid: string | null;
                    pdf_sha256: string;
                    pdf_storage_path: string;
                    person_id: string;
                    record_hmac: string;
                    signature_method: string;
                    signed_at: string;
                    signed_by_email: string | null;
                    signed_by_name: string;
                    signed_by_role: string;
                    signer_details: Json | null;
                    signer_id_masked: string | null;
                    status: string;
                    tenant_id: string;
                    user_agent: string | null;
                    viewed_at: string | null;
                    wording_snapshot: string;
                };
                Insert: {
                    accept_language?: string | null;
                    account_member_id?: string | null;
                    consent_template_id: string;
                    consent_version: number;
                    consent_version_hash: string;
                    created_at?: string;
                    guardian_confirmed?: boolean;
                    hmac_key_version?: number;
                    id?: string;
                    idempotency_key: string;
                    ip_address?: unknown;
                    offering_id?: string | null;
                    otp_verify_sid?: string | null;
                    pdf_sha256: string;
                    pdf_storage_path: string;
                    person_id: string;
                    record_hmac: string;
                    signature_method?: string;
                    signed_at?: string;
                    signed_by_email?: string | null;
                    signed_by_name: string;
                    signed_by_role?: string;
                    signer_details?: Json | null;
                    signer_id_masked?: string | null;
                    status?: string;
                    tenant_id: string;
                    user_agent?: string | null;
                    viewed_at?: string | null;
                    wording_snapshot: string;
                };
                Update: {
                    accept_language?: string | null;
                    account_member_id?: string | null;
                    consent_template_id?: string;
                    consent_version?: number;
                    consent_version_hash?: string;
                    created_at?: string;
                    guardian_confirmed?: boolean;
                    hmac_key_version?: number;
                    id?: string;
                    idempotency_key?: string;
                    ip_address?: unknown;
                    offering_id?: string | null;
                    otp_verify_sid?: string | null;
                    pdf_sha256?: string;
                    pdf_storage_path?: string;
                    person_id?: string;
                    record_hmac?: string;
                    signature_method?: string;
                    signed_at?: string;
                    signed_by_email?: string | null;
                    signed_by_name?: string;
                    signed_by_role?: string;
                    signer_details?: Json | null;
                    signer_id_masked?: string | null;
                    status?: string;
                    tenant_id?: string;
                    user_agent?: string | null;
                    viewed_at?: string | null;
                    wording_snapshot?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "waiver_evidence_account_member_id_fkey";
                        columns: ["account_member_id"];
                        isOneToOne: false;
                        referencedRelation: "account_members";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "waiver_evidence_consent_template_id_fkey";
                        columns: ["consent_template_id"];
                        isOneToOne: false;
                        referencedRelation: "consent_templates";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "waiver_evidence_offering_id_fkey";
                        columns: ["offering_id"];
                        isOneToOne: false;
                        referencedRelation: "offerings";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "waiver_evidence_person_id_fkey";
                        columns: ["person_id"];
                        isOneToOne: false;
                        referencedRelation: "people";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "waiver_evidence_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            waiver_evidence_pdfs: {
                Row: {
                    generated_at: string;
                    generated_by: string | null;
                    pdf_sha256: string;
                    pdf_storage_path: string;
                    reason: string;
                    tenant_id: string;
                    waiver_evidence_id: string;
                };
                Insert: {
                    generated_at?: string;
                    generated_by?: string | null;
                    pdf_sha256: string;
                    pdf_storage_path: string;
                    reason?: string;
                    tenant_id: string;
                    waiver_evidence_id: string;
                };
                Update: {
                    generated_at?: string;
                    generated_by?: string | null;
                    pdf_sha256?: string;
                    pdf_storage_path?: string;
                    reason?: string;
                    tenant_id?: string;
                    waiver_evidence_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "waiver_evidence_pdfs_generated_by_fkey";
                        columns: ["generated_by"];
                        isOneToOne: false;
                        referencedRelation: "user_profiles";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "waiver_evidence_pdfs_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "waiver_evidence_pdfs_waiver_evidence_id_fkey";
                        columns: ["waiver_evidence_id"];
                        isOneToOne: true;
                        referencedRelation: "waiver_evidence";
                        referencedColumns: ["id"];
                    }
                ];
            };
        };
        Views: {
            client_job_details: {
                Row: {
                    created_at: string | null;
                    engagement_id: string | null;
                    gallery_released: boolean | null;
                    job_status: string | null;
                    location: string | null;
                    tenant_id: string | null;
                    updated_at: string | null;
                };
                Insert: {
                    created_at?: string | null;
                    engagement_id?: string | null;
                    gallery_released?: never;
                    job_status?: string | null;
                    location?: string | null;
                    tenant_id?: string | null;
                    updated_at?: string | null;
                };
                Update: {
                    created_at?: string | null;
                    engagement_id?: string | null;
                    gallery_released?: never;
                    job_status?: string | null;
                    location?: string | null;
                    tenant_id?: string | null;
                    updated_at?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "job_details_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: true;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "job_details_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            enrolment_month_balances: {
                Row: {
                    due_minor: number | null;
                    engagement_id: string | null;
                    first_paid_at: string | null;
                    last_paid_at: string | null;
                    left_minor: number | null;
                    paid_minor: number | null;
                    period: string | null;
                    tenant_id: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "payments_engagement_id_fkey";
                        columns: ["engagement_id"];
                        isOneToOne: false;
                        referencedRelation: "engagements";
                        referencedColumns: ["id"];
                    },
                    {
                        foreignKeyName: "payments_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
            staff_names: {
                Row: {
                    id: string | null;
                    name: string | null;
                    tenant_id: string | null;
                };
                Insert: {
                    id?: string | null;
                    name?: string | null;
                    tenant_id?: string | null;
                };
                Update: {
                    id?: string | null;
                    name?: string | null;
                    tenant_id?: string | null;
                };
                Relationships: [
                    {
                        foreignKeyName: "staff_tenant_id_fkey";
                        columns: ["tenant_id"];
                        isOneToOne: false;
                        referencedRelation: "tenants";
                        referencedColumns: ["id"];
                    }
                ];
            };
        };
        Functions: {
            accept_quote: {
                Args: {
                    p_selected_line_ids?: string[];
                    p_tenant_id: string;
                    p_token: string;
                };
                Returns: Json;
            };
            acknowledge_studio_legal_pack: {
                Args: {
                    p_drafts?: string[];
                    p_language: string;
                    p_version: string;
                };
                Returns: string;
            };
            add_child_with_parent: {
                Args: {
                    p_account_id?: string;
                    p_came_from?: Json;
                    p_child_dob?: string;
                    p_child_name: string;
                    p_parent_email?: string;
                    p_parent_name?: string;
                    p_parent_phone?: string;
                };
                Returns: Json;
            };
            add_health_fund_visit: {
                Args: {
                    p_app: string;
                    p_offering_id: string;
                    p_session_date: string;
                    p_visitor_name: string;
                };
                Returns: string;
            };
            add_job_photo_shop_photos: {
                Args: {
                    p_engagement_id: string;
                    p_photos: Json;
                };
                Returns: Json;
            };
            add_platform_founder_place: {
                Args: {
                    p_code: string;
                    p_email: string;
                    p_last_day: string;
                };
                Returns: string;
            };
            add_studio_help_parts: {
                Args: {
                    p_parts: string[];
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            admin_enrolment_lookup_email: {
                Args: {
                    p_email: string;
                };
                Returns: Json;
            };
            admin_get_document_signed_url_path: {
                Args: {
                    p_payment_id: string;
                };
                Returns: string;
            };
            admin_get_payment_document: {
                Args: {
                    p_payment_id: string;
                };
                Returns: {
                    document_pdf_path: string;
                    document_stored_at: string;
                    document_type: string;
                    external_document_id: string;
                    external_document_number: string;
                    invoice_url: string;
                    legal_hold: boolean;
                    payment_id: string;
                    retention_expires_at: string;
                    tenant_id: string;
                }[];
            };
            advance_job_statuses: {
                Args: {
                    p_now?: string;
                };
                Returns: Json;
            };
            apply_class_coupon: {
                Args: {
                    p_code: string;
                    p_engagement_id: string;
                };
                Returns: Json;
            };
            apply_client_discount_now: {
                Args: {
                    p_emails: string[];
                };
                Returns: number;
            };
            apply_request_coupon: {
                Args: {
                    p_code: string;
                    p_token: string;
                };
                Returns: Json;
            };
            approve_age_review_engagement: {
                Args: {
                    p_admin_reason?: string;
                    p_engagement_id: string;
                };
                Returns: Json;
            };
            ask_for_payment: {
                Args: {
                    p_amount_minor: number;
                    p_engagement_id?: string;
                    p_label: string;
                    p_person_id: string;
                };
                Returns: Json;
            };
            assert_age_ineligible_for_offering: {
                Args: {
                    p_offering_id: string;
                    p_person_id: string;
                    p_tenant_id: string;
                };
                Returns: number;
            };
            assert_can_request_age_review: {
                Args: {
                    p_person_id: string;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            assign_setup_offers: {
                Args: {
                    p_days: number;
                    p_gap_days?: number;
                    p_part_price: number;
                    p_places: number;
                    p_price_agorot: number;
                    p_setup_fee: number;
                };
                Returns: {
                    accepted_at: string | null;
                    answered_at: string | null;
                    charge_amount_agorot: number | null;
                    charge_error: string | null;
                    charge_status: string;
                    chosen_part: string | null;
                    created_at: string;
                    email_sent_at: string | null;
                    expires_at: string | null;
                    first_payment_id: string | null;
                    id: string;
                    kind: string;
                    managed_alone: boolean | null;
                    offered_at: string;
                    paid_at: string | null;
                    price_agorot: number;
                    refund_agorot: number | null;
                    refund_attempts: number;
                    refund_error: string | null;
                    refund_status: string;
                    refunded_at: string | null;
                    status: string;
                    takbull_order_ref: string | null;
                    tenant_id: string;
                    updated_at: string;
                }[];
                SetofOptions: {
                    from: "*";
                    to: "platform_setup_offers";
                    isOneToOne: false;
                    isSetofReturn: true;
                };
            };
            assign_studio_owner: {
                Args: {
                    p_tenant_id: string;
                    p_user_id: string;
                };
                Returns: undefined;
            };
            begin_takbull_account: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: string;
            };
            book_class_with_card: {
                Args: {
                    p_card_id: string;
                    p_offering_id: string;
                    p_person_id?: string;
                    p_session_date: string;
                };
                Returns: {
                    card_id: string;
                    created_at: string;
                    created_by: string | null;
                    id: string;
                    offering_id: string;
                    person_id: string;
                    session_date: string;
                    starts_at: string;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                    walk_in: boolean;
                };
                SetofOptions: {
                    from: "*";
                    to: "class_card_visits";
                    isOneToOne: true;
                    isSetofReturn: false;
                };
            };
            cancel_active_engagement: {
                Args: {
                    p_engagement_id: string;
                    p_reason?: string;
                };
                Returns: Json;
            };
            cancel_class_card_booking: {
                Args: {
                    p_visit_id: string;
                };
                Returns: {
                    card_id: string;
                    created_at: string;
                    created_by: string | null;
                    id: string;
                    offering_id: string;
                    person_id: string;
                    session_date: string;
                    starts_at: string;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                    walk_in: boolean;
                };
                SetofOptions: {
                    from: "*";
                    to: "class_card_visits";
                    isOneToOne: true;
                    isSetofReturn: false;
                };
            };
            cancel_engagement: {
                Args: {
                    p_engagement_id: string;
                    p_reason?: string;
                };
                Returns: Json;
            };
            cancel_shop_order: {
                Args: {
                    p_order_id: string;
                };
                Returns: undefined;
            };
            card_account_open_for: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: boolean;
            };
            card_onboarding_live: {
                Args: never;
                Returns: boolean;
            };
            card_onboarding_open_for: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: boolean;
            };
            check_in_with_class_card: {
                Args: {
                    p_card_id: string;
                    p_offering_id: string;
                    p_person_id?: string;
                    p_session_date: string;
                };
                Returns: {
                    card_id: string;
                    created_at: string;
                    created_by: string | null;
                    id: string;
                    offering_id: string;
                    person_id: string;
                    session_date: string;
                    starts_at: string;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                    walk_in: boolean;
                };
                SetofOptions: {
                    from: "*";
                    to: "class_card_visits";
                    isOneToOne: true;
                    isSetofReturn: false;
                };
            };
            check_subdomain_available: {
                Args: {
                    p_subdomain: string;
                };
                Returns: boolean;
            };
            claim_automatic_email: {
                Args: {
                    p_email_key: string;
                    p_engagement_id: string;
                    p_quote_id: string;
                    p_recipient_email: string;
                    p_tenant_id: string;
                };
                Returns: string;
            };
            claim_private_offer: {
                Args: {
                    p_code: string;
                };
                Returns: string;
            };
            claim_private_offer_for: {
                Args: {
                    p_code: string;
                    p_tenant_id: string;
                };
                Returns: string;
            };
            claim_saved_email_send: {
                Args: never;
                Returns: Json;
            };
            cleanup_expired_otps: {
                Args: never;
                Returns: undefined;
            };
            cleanup_old_verification_attempts: {
                Args: never;
                Returns: number;
            };
            clear_cash_collected: {
                Args: {
                    p_offering_id: string;
                    p_person_id: string;
                    p_session_date: string;
                };
                Returns: boolean;
            };
            client_came_from_fill: {
                Args: {
                    p_came_from: Json;
                    p_person_id: string;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            client_import_add_shoots: {
                Args: {
                    p_batch_id: string;
                    p_person_id: string;
                    p_shoots: Json;
                    p_tenant_id: string;
                };
                Returns: number;
            };
            client_import_admin_tenant: {
                Args: never;
                Returns: string;
            };
            client_import_birthday: {
                Args: {
                    p_row: Json;
                };
                Returns: string;
            };
            client_import_client_in_use: {
                Args: {
                    p_batch_id: string;
                    p_person_id: string;
                    p_tenant_id: string;
                };
                Returns: boolean;
            };
            client_import_drop_shoot: {
                Args: {
                    p_engagement_id: string;
                };
                Returns: boolean;
            };
            client_import_find_client: {
                Args: {
                    p_email: string;
                    p_phone: string;
                    p_tenant_id: string;
                };
                Returns: {
                    name: string;
                    person_id: string;
                    reason: string;
                }[];
            };
            client_import_keep_own: {
                Args: {
                    p_batch_id: string;
                    p_own: Json;
                    p_person_id: string;
                    p_tenant_id: string;
                };
                Returns: Json;
            };
            client_import_matches: {
                Args: {
                    p_clients: Json;
                };
                Returns: Json;
            };
            client_import_new_client: {
                Args: {
                    p_batch_id: string;
                    p_email: string;
                    p_families: boolean;
                    p_name: string;
                    p_phone: string;
                    p_photographer: boolean;
                    p_row: Json;
                    p_tenant_id: string;
                };
                Returns: Json;
            };
            client_import_phone_key: {
                Args: {
                    p_phone: string;
                };
                Returns: string;
            };
            client_import_row_details: {
                Args: {
                    p_row: Json;
                };
                Returns: Json;
            };
            client_import_set_came_from: {
                Args: {
                    p_person_id: string;
                    p_row: Json;
                    p_tenant_id: string;
                };
                Returns: boolean;
            };
            client_import_set_referrals: {
                Args: {
                    p_names: string[];
                    p_people: string[];
                    p_tenant_id: string;
                };
                Returns: number;
            };
            client_import_shoot_links: {
                Args: {
                    p_client: number;
                    p_person_id: string;
                    p_shoots: Json;
                    p_tenant_id: string;
                };
                Returns: Json;
            };
            client_import_shoot_package: {
                Args: {
                    p_name: string;
                    p_tenant_id: string;
                };
                Returns: string;
            };
            client_import_source_id: {
                Args: {
                    p_name: string;
                    p_tenant_id: string;
                };
                Returns: string;
            };
            client_links_are_own: {
                Args: {
                    p_billing_account_id: string;
                    p_person_id: string;
                    p_tenant_id: string;
                    p_waiver_evidence_id: string;
                };
                Returns: {
                    billing_ok: boolean;
                    waiver_ok: boolean;
                }[];
            };
            complete_automatic_email: {
                Args: {
                    p_external_msg_id?: string;
                    p_failure_reason?: string;
                    p_log_id: string;
                    p_status: string;
                };
                Returns: undefined;
            };
            complete_import_waiting_rows: {
                Args: {
                    p_items: Json;
                };
                Returns: Json;
            };
            compute_studio_stats: {
                Args: {
                    p_day: string;
                    p_tenant_id: string;
                };
                Returns: Json;
            };
            convert_lead_to_job: {
                Args: {
                    p_booked_ends_at?: string;
                    p_booked_starts_at?: string;
                    p_lead_id: string;
                    p_location?: string;
                    p_notes?: string;
                    p_offering_id?: string;
                };
                Returns: Json;
            };
            count_sticky_bar_click: {
                Args: {
                    p_lang: string;
                    p_page: string;
                };
                Returns: undefined;
            };
            create_agent_link: {
                Args: {
                    p_name: string;
                    p_show_names?: boolean;
                };
                Returns: Json;
            };
            create_expense: {
                Args: {
                    p_category_id: string;
                    p_corrects_expense_id?: string;
                    p_currency: string;
                    p_description: string;
                    p_expense_date: string;
                    p_expense_id: string;
                    p_pretax_amount_minor: number;
                    p_receipt_storage_path: string;
                    p_supplier_name: string;
                    p_supplier_vat_number: string;
                    p_total_amount_minor: number;
                    p_vat_amount_minor: number;
                };
                Returns: string;
            };
            create_job: {
                Args: {
                    p_booked_ends_at?: string;
                    p_booked_starts_at?: string;
                    p_came_from?: Json;
                    p_client_email?: string;
                    p_client_name?: string;
                    p_client_phone?: string;
                    p_location?: string;
                    p_notes?: string;
                    p_offering_id: string;
                    p_person_id?: string;
                };
                Returns: Json;
            };
            create_job_payment_requests: {
                Args: {
                    p_engagement_id: string;
                    p_requests: Json;
                };
                Returns: Json;
            };
            create_job_photo_order: {
                Args: {
                    p_all_photos?: boolean;
                    p_engagement_id: string;
                    p_items: Json;
                    p_label?: string;
                    p_pay_by_cash?: boolean;
                    p_person_id: string;
                    p_products?: Json;
                };
                Returns: Json;
            };
            create_scheduling_hold: {
                Args: {
                    p_client_email: string;
                    p_client_name: string;
                    p_client_phone?: string;
                    p_ends_at: string;
                    p_offering_id: string;
                    p_starts_at: string;
                    p_subdomain: string;
                };
                Returns: {
                    expires_at: string;
                    hold_id: string;
                }[];
            };
            create_self_serve_studio: {
                Args: {
                    p_accent_color: string;
                    p_bookings_close_at?: string;
                    p_country: string;
                    p_currency: string;
                    p_invoicing_provider: string;
                    p_ip_address?: unknown;
                    p_language_default: string;
                    p_name: string;
                    p_payment_provider: string;
                    p_phone_region: string;
                    p_plan: string;
                    p_primary_color: string;
                    p_subdomain: string;
                    p_terms_language: string;
                    p_terms_version: string;
                    p_trial_ends_at?: string;
                    p_user_agent?: string;
                    p_user_id: string;
                    p_vertical: string;
                };
                Returns: string;
            };
            custom_domain_enabled: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: boolean;
            };
            custom_domain_hostname_available: {
                Args: {
                    p_hostname: string;
                    p_tenant_id: string;
                };
                Returns: boolean;
            };
            decline_age_review_engagement: {
                Args: {
                    p_engagement_id: string;
                    p_reason?: string;
                };
                Returns: Json;
            };
            decline_public_quote: {
                Args: {
                    p_reason?: string;
                    p_tenant_id: string;
                    p_token: string;
                };
                Returns: Json;
            };
            delete_client: {
                Args: {
                    p_confirm?: boolean;
                    p_person_id: string;
                    p_with_parent?: boolean;
                };
                Returns: Json;
            };
            delete_import_sheet: {
                Args: {
                    p_id: string;
                };
                Returns: string;
            };
            delete_job_photo_shop_photo: {
                Args: {
                    p_photo_id: string;
                };
                Returns: string;
            };
            delete_shop_product: {
                Args: {
                    p_product_id: string;
                };
                Returns: string;
            };
            deliver_job_photo_order: {
                Args: {
                    p_delivery_url: string;
                    p_order_id: string;
                };
                Returns: Json;
            };
            disconnect_tenant_google_calendar: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            disconnect_tenant_smugmug: {
                Args: never;
                Returns: undefined;
            };
            dismiss_payment_screenshot: {
                Args: {
                    p_id: string;
                };
                Returns: undefined;
            };
            end_platform_founder_place: {
                Args: {
                    p_id: string;
                };
                Returns: undefined;
            };
            engagement_age_at_season_start: {
                Args: {
                    p_offering_id: string;
                    p_person_id: string;
                };
                Returns: number;
            };
            export_tenant_data: {
                Args: never;
                Returns: Json;
            };
            extend_class_card: {
                Args: {
                    p_card_id: string;
                };
                Returns: {
                    account_id: string | null;
                    card_type_id: string;
                    class_count: number;
                    created_at: string;
                    created_by: string | null;
                    currency: string;
                    extended_at: string | null;
                    extension_requested_at: string | null;
                    id: string;
                    name: string;
                    payment_id: string | null;
                    person_id: string;
                    price_minor: number;
                    starts_on: string | null;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                    valid_until: string | null;
                };
                SetofOptions: {
                    from: "*";
                    to: "class_cards";
                    isOneToOne: true;
                    isSetofReturn: false;
                };
            };
            fill_client_came_from: {
                Args: {
                    p_came_from: Json;
                    p_person_id: string;
                };
                Returns: undefined;
            };
            finance_import_keep_waiting: {
                Args: {
                    p_batch_id: string;
                    p_label: string;
                    p_row: Json;
                    p_tenant_id: string;
                };
                Returns: boolean;
            };
            finance_import_row: {
                Args: {
                    p_batch_id: string;
                    p_label: string;
                    p_row: Json;
                    p_tenant_id: string;
                    p_uid: string;
                };
                Returns: string;
            };
            finance_summary_for_tenant: {
                Args: {
                    p_end_date: string;
                    p_start_date: string;
                    p_tenant_id: string;
                };
                Returns: {
                    failed_payments_7d: number;
                    net_expenses_minor: number;
                    net_revenue_minor: number;
                    outstanding_engagements: number;
                    payment_count: number;
                }[];
            };
            find_contacts_by_phone: {
                Args: {
                    p_phone: string;
                };
                Returns: {
                    lead_id: string;
                    person_id: string;
                    tenant_id: string;
                }[];
            };
            find_lead_by_phone: {
                Args: {
                    p_name: string;
                    p_phone: string;
                    p_tenant_id: string;
                };
                Returns: string;
            };
            founder_places_left: {
                Args: never;
                Returns: number;
            };
            get_admin_dashboard_overview: {
                Args: never;
                Returns: Json;
            };
            get_admin_quote: {
                Args: {
                    p_quote_id: string;
                };
                Returns: Json;
            };
            get_app_encryption_key: {
                Args: never;
                Returns: string;
            };
            get_available_slots: {
                Args: {
                    p_date: string;
                    p_offering_id: string;
                    p_subdomain: string;
                };
                Returns: {
                    ends_at: string;
                    starts_at: string;
                }[];
            };
            get_available_slots_moving: {
                Args: {
                    p_date: string;
                    p_moving: string;
                    p_offering_id: string;
                    p_subdomain: string;
                };
                Returns: {
                    ends_at: string;
                    starts_at: string;
                }[];
            };
            get_billing_account_payment_method: {
                Args: {
                    p_billing_account_id: string;
                };
                Returns: {
                    card_brand: string;
                    exp_month: number;
                    exp_year: number;
                    is_default: boolean;
                    last4: string;
                }[];
            };
            get_bookable_offerings_by_subdomain: {
                Args: {
                    p_subdomain: string;
                };
                Returns: {
                    bookable_from: string;
                    bookable_until: string;
                    booking_closed: boolean;
                    booking_texts: Json;
                    currency: string;
                    duration_mins: number;
                    has_video_link: boolean;
                    hold_expiry_mins: number;
                    id: string;
                    late_cancel_hours: number;
                    location: string;
                    name: string;
                    online_booking: boolean;
                    price_display: string;
                    price_minor: number;
                    quote_request: boolean;
                    refund_on_client_cancel: boolean;
                    release_unpaid: boolean;
                }[];
            };
            get_cash_to_confirm: {
                Args: never;
                Returns: Json;
            };
            get_class_card_register: {
                Args: {
                    p_offering_id: string;
                    p_session_date: string;
                };
                Returns: Json;
            };
            get_class_register: {
                Args: {
                    p_offering_id: string;
                    p_session_date: string;
                };
                Returns: Json;
            };
            get_client_job_gallery: {
                Args: {
                    p_engagement_id: string;
                };
                Returns: Json;
            };
            get_client_photo_shop: {
                Args: {
                    p_engagement_id: string;
                };
                Returns: Json;
            };
            get_client_receipt_details: {
                Args: {
                    p_person_id: string;
                };
                Returns: Json;
            };
            get_cron_secret: {
                Args: never;
                Returns: string;
            };
            get_engagement_person_id: {
                Args: {
                    p_engagement_id: string;
                };
                Returns: string;
            };
            get_finance_summary: {
                Args: {
                    p_end_date: string;
                    p_start_date: string;
                };
                Returns: {
                    failed_payments_7d: number;
                    net_expenses_minor: number;
                    net_revenue_minor: number;
                    outstanding_engagements: number;
                    payment_count: number;
                }[];
            };
            get_google_calendar_connection: {
                Args: never;
                Returns: {
                    connected: boolean;
                    email: string;
                }[];
            };
            get_grow_webhook_key_status: {
                Args: never;
                Returns: {
                    configured: boolean;
                    created_at: string;
                    key_version: number;
                }[];
            };
            get_grow_webhook_secret: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: {
                    webhook_secret: string;
                }[];
            };
            get_health_fund_visits: {
                Args: {
                    p_offering_id: string;
                    p_session_date: string;
                };
                Returns: Json;
            };
            get_job_photo_shop: {
                Args: {
                    p_engagement_id: string;
                };
                Returns: Json;
            };
            get_lead_form: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: Json;
            };
            get_lead_form_invite: {
                Args: {
                    p_tenant_id: string;
                    p_token: string;
                };
                Returns: Json;
            };
            get_my_account_ids: {
                Args: never;
                Returns: string[];
            };
            get_my_class_card_sessions: {
                Args: {
                    p_card_id: string;
                    p_days?: number;
                };
                Returns: Json;
            };
            get_my_class_cards: {
                Args: never;
                Returns: {
                    class_count: number;
                    classes_left: number;
                    extended_at: string;
                    extension_requested_at: string;
                    id: string;
                    name: string;
                    pay_token: string;
                    person_id: string;
                    shared: boolean;
                    starts_on: string;
                    status: string;
                    valid_until: string;
                }[];
            };
            get_my_last_signer_details: {
                Args: never;
                Returns: Json;
            };
            get_my_person_id: {
                Args: never;
                Returns: string;
            };
            get_my_profile: {
                Args: never;
                Returns: {
                    country: string;
                    created_at: string;
                    email: string;
                    full_name: string;
                    id: string;
                    is_platform_support: boolean;
                    language: string;
                    person_id: string;
                    role: string[];
                    sign_in_off: boolean;
                    tenant_id: string;
                    updated_at: string;
                }[];
            };
            get_my_shop_orders: {
                Args: never;
                Returns: Json;
            };
            get_my_teaching: {
                Args: never;
                Returns: Json;
            };
            get_my_tenant_id: {
                Args: never;
                Returns: string;
            };
            get_named_lead_form: {
                Args: {
                    p_slug: string;
                    p_tenant_id: string;
                };
                Returns: Json;
            };
            get_osek_patur_year: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: Json;
            };
            get_pending_waiver_engagement: {
                Args: {
                    p_engagement_id: string;
                };
                Returns: {
                    current_status: string;
                    offering_id: string;
                    person_id: string;
                }[];
            };
            get_person_class_cards: {
                Args: {
                    p_person_id: string;
                };
                Returns: {
                    class_count: number;
                    classes_left: number;
                    created_at: string;
                    extended_at: string;
                    extension_requested_at: string;
                    id: string;
                    name: string;
                    payment_id: string;
                    shared: boolean;
                    starts_on: string;
                    status: string;
                    valid_until: string;
                }[];
            };
            get_person_consents: {
                Args: {
                    p_person_id: string;
                };
                Returns: {
                    created_at: string;
                    granted: boolean;
                    kind: string;
                    source: string;
                    wording: string;
                }[];
            };
            get_platform_takbull_credentials: {
                Args: never;
                Returns: {
                    api_key: string;
                    api_secret: string;
                }[];
            };
            get_platform_terms_acceptance: {
                Args: {
                    p_tenant_id: string;
                    p_version: string;
                };
                Returns: boolean;
            };
            get_public_class_places: {
                Args: {
                    p_subdomain: string;
                };
                Returns: {
                    offering_id: string;
                    places_left: number;
                }[];
            };
            get_public_offerings_by_subdomain: {
                Args: {
                    p_subdomain: string;
                };
                Returns: {
                    billing_interval: string;
                    billing_mode: string;
                    category_id: string;
                    category_name: string;
                    cover_image_path: string;
                    currency: string;
                    day_of_week: number;
                    end_time: string;
                    id: string;
                    location: string;
                    max_age: number;
                    max_capacity: number;
                    min_age: number;
                    name: string;
                    price_minor: number;
                    season_id: string;
                    season_start_date: string;
                    start_time: string;
                    status: string;
                    tenant_id: string;
                    tenant_subdomain: string;
                    updated_at: string;
                    waiver_required: boolean;
                }[];
            };
            get_public_quote: {
                Args: {
                    p_tenant_id: string;
                    p_token: string;
                };
                Returns: Json;
            };
            get_public_schedule_events_by_subdomain: {
                Args: {
                    p_end: string;
                    p_start: string;
                    p_subdomain: string;
                };
                Returns: {
                    ends_at: string;
                    event_type: string;
                    id: string;
                    offering_id: string;
                    starts_at: string;
                    title: string;
                }[];
            };
            get_public_shop_catalogue: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: Json;
            };
            get_schedule_events: {
                Args: {
                    p_end: string;
                    p_start: string;
                    p_tenant_id: string;
                };
                Returns: {
                    ends_at: string;
                    event_type: string;
                    id: string;
                    offering_id: string;
                    ref_id: string;
                    starts_at: string;
                    title: string;
                }[];
            };
            get_shop_catalogue: {
                Args: never;
                Returns: Json;
            };
            get_signed_record_details: {
                Args: {
                    p_evidence_id: string;
                };
                Returns: Json;
            };
            get_studio_card_token: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: string;
            };
            get_studio_shop_orders: {
                Args: never;
                Returns: Json;
            };
            get_studio_week_glance: {
                Args: never;
                Returns: Json;
            };
            get_supabase_functions_url: {
                Args: never;
                Returns: string;
            };
            get_tenant_config_by_host: {
                Args: {
                    p_host: string;
                };
                Returns: {
                    accent_color: string;
                    accessibility_statement_url: string;
                    chrome_style: string;
                    client_booking: boolean;
                    country: string;
                    currency: string;
                    enabled_features: string[];
                    family_accounts: boolean;
                    font_pair: string;
                    id: string;
                    invoicing_provider: string;
                    labels: Json;
                    language_default: string;
                    logo_autofix: boolean;
                    logo_dark_tone: Json;
                    logo_dark_url: string;
                    logo_tone: Json;
                    logo_url: string;
                    name: string;
                    offline_payment_instructions: string;
                    payment_flow: string;
                    payment_provider: string;
                    payment_provider_public_key: string;
                    payment_provider_secret_configured: boolean;
                    payment_provider_updated_at: string;
                    payment_provider_webhook_configured: boolean;
                    plan: Database["public"]["Enums"]["tenant_plan"];
                    primary_color: string;
                    privacy_policy_url: string;
                    skin: string;
                    takes_cards: boolean;
                    teaches_classes: boolean;
                    tenant_subdomain: string;
                    terms_url: string;
                }[];
            };
            get_tenant_config_by_subdomain: {
                Args: {
                    p_subdomain: string;
                };
                Returns: {
                    accent_color: string;
                    accessibility_statement_url: string;
                    chrome_style: string;
                    client_booking: boolean;
                    country: string;
                    currency: string;
                    enabled_features: string[];
                    family_accounts: boolean;
                    font_pair: string;
                    id: string;
                    invoicing_provider: string;
                    labels: Json;
                    language_default: string;
                    logo_autofix: boolean;
                    logo_dark_tone: Json;
                    logo_dark_url: string;
                    logo_tone: Json;
                    logo_url: string;
                    name: string;
                    offline_payment_instructions: string;
                    payment_flow: string;
                    payment_provider: string;
                    payment_provider_public_key: string;
                    payment_provider_secret_configured: boolean;
                    payment_provider_updated_at: string;
                    payment_provider_webhook_configured: boolean;
                    plan: Database["public"]["Enums"]["tenant_plan"];
                    primary_color: string;
                    privacy_policy_url: string;
                    skin: string;
                    takes_cards: boolean;
                    teaches_classes: boolean;
                    tenant_subdomain: string;
                    terms_url: string;
                }[];
            };
            get_tenant_features: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: string[];
            };
            get_tenant_google_credentials: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: {
                    access_token: string;
                    calendar_id: string;
                    email: string;
                    refresh_token: string;
                    token_expires_at: string;
                }[];
            };
            get_tenant_invoicing_credentials: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: {
                    invoicing_account_id: string;
                    invoicing_api_key: string;
                    invoicing_secret: string;
                }[];
            };
            get_tenant_legal_documents: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: {
                    content: string;
                    document: string;
                    file_name: string;
                    kind: string;
                    language: string;
                    storage_path: string;
                    uploaded_at: string;
                }[];
            };
            get_tenant_legal_profile: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: {
                    contact_email: string;
                    health_declaration: boolean;
                    language_default: string;
                    legal_pack_ack_drafts: string[];
                    legal_pack_acknowledged_at: string;
                    legal_pack_required: boolean;
                    legal_pages_published: boolean;
                    legal_profile: Json;
                    legal_profile_updated_at: string;
                    name: string;
                    skin: string;
                    skin_health_declaration: boolean;
                    skin_legal_addon: string;
                    skin_name_en: string;
                    skin_name_he: string;
                    teaches_classes: boolean;
                    tenant_id: string;
                }[];
            };
            get_tenant_payment_credentials: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: {
                    payment_provider_public_key: string;
                    payment_provider_secret_key: string;
                    payment_provider_webhook_secret: string;
                }[];
            };
            get_tenant_smugmug_credentials: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: {
                    access_secret: string;
                    access_token: string;
                    api_key: string;
                    api_secret: string;
                    oauth_pending: string;
                }[];
            };
            get_tenant_takbull_credentials: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: {
                    api_key: string;
                    api_secret: string;
                }[];
            };
            get_tenant_today: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: string;
            };
            get_tenant_tranzila_credentials: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: {
                    app_key: string;
                    secret_key: string;
                    terminal_name: string;
                }[];
            };
            get_tenant_waiver_link_secret: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: string;
            };
            get_tenant_yesh_credentials: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: {
                    api_key: string;
                    company_id: string;
                }[];
            };
            guest_enrolment_check_email: {
                Args: {
                    p_email: string;
                    p_subdomain: string;
                };
                Returns: Json;
            };
            guest_enrolment_create_adult: {
                Args: {
                    p_date_of_birth?: string;
                    p_email: string;
                    p_name: string;
                    p_phone?: string;
                    p_subdomain: string;
                };
                Returns: Json;
            };
            guest_enrolment_create_engagement: {
                Args: {
                    p_offering_id: string;
                    p_season_id: string;
                    p_student_person_id: string;
                    p_subdomain: string;
                };
                Returns: Json;
            };
            guest_enrolment_create_family: {
                Args: {
                    p_guardian_email: string;
                    p_guardian_name: string;
                    p_guardian_phone: string;
                    p_student_dob: string;
                    p_student_name: string;
                    p_subdomain: string;
                };
                Returns: Json;
            };
            guest_enrolment_request_age_review: {
                Args: {
                    p_note: string;
                    p_offering_id: string;
                    p_season_id: string;
                    p_student_person_id: string;
                    p_subdomain: string;
                };
                Returns: Json;
            };
            import_clients: {
                Args: {
                    p_clients: Json;
                    p_file_name: string;
                    p_mapping: Json;
                    p_sheet_name: string;
                };
                Returns: Json;
            };
            import_finance_rows: {
                Args: {
                    p_file_fingerprint: string;
                    p_file_name: string;
                    p_mapping: Json;
                    p_rows: Json;
                    p_sheet_name: string;
                };
                Returns: Json;
            };
            import_sheet_orphan_paths: {
                Args: {
                    p_limit?: number;
                };
                Returns: string[];
            };
            import_sheet_path: {
                Args: {
                    p_file_name: string;
                    p_sheet_id: string;
                    p_tenant_id: string;
                };
                Returns: string;
            };
            imported_income_last_word: {
                Args: {
                    p_key: string;
                };
                Returns: string;
            };
            imported_income_name_key: {
                Args: {
                    p_value: string;
                };
                Returns: string;
            };
            increment_verification_attempt: {
                Args: {
                    p_channel: string;
                    p_contact_point: string;
                    p_tenant_id: string;
                };
                Returns: {
                    attempt_count: number;
                    blocked_until: string;
                }[];
            };
            is_active_custom_domain: {
                Args: {
                    p_host: string;
                };
                Returns: boolean;
            };
            is_automatic_email_enabled: {
                Args: {
                    p_email_key: string;
                    p_tenant_id: string;
                };
                Returns: boolean;
            };
            is_client_direct_write: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: boolean;
            };
            is_language: {
                Args: {
                    p_code: string;
                };
                Returns: boolean;
            };
            is_legal_language: {
                Args: {
                    p_code: string;
                };
                Returns: boolean;
            };
            is_minor: {
                Args: {
                    date_of_birth: string;
                };
                Returns: boolean;
            };
            is_my_studio_admin: {
                Args: never;
                Returns: boolean;
            };
            is_platform_owner_email: {
                Args: {
                    p_email: string;
                };
                Returns: boolean;
            };
            is_reserved_subdomain: {
                Args: {
                    p_subdomain: string;
                };
                Returns: boolean;
            };
            is_service_role: {
                Args: never;
                Returns: boolean;
            };
            is_studio_words: {
                Args: {
                    p_words: Json;
                };
                Returns: boolean;
            };
            is_super_admin: {
                Args: never;
                Returns: boolean;
            };
            is_takbull_launched: {
                Args: never;
                Returns: boolean;
            };
            is_teacher_for_offering: {
                Args: {
                    p_offering_id: string;
                };
                Returns: boolean;
            };
            is_valid_israeli_id: {
                Args: {
                    p_id: string;
                };
                Returns: boolean;
            };
            issue_class_card: {
                Args: {
                    p_card_type_id: string;
                    p_payment_id?: string;
                    p_person_id: string;
                };
                Returns: {
                    account_id: string | null;
                    card_type_id: string;
                    class_count: number;
                    created_at: string;
                    created_by: string | null;
                    currency: string;
                    extended_at: string | null;
                    extension_requested_at: string | null;
                    id: string;
                    name: string;
                    payment_id: string | null;
                    person_id: string;
                    price_minor: number;
                    starts_on: string | null;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                    valid_until: string | null;
                };
                SetofOptions: {
                    from: "*";
                    to: "class_cards";
                    isOneToOne: true;
                    isSetofReturn: false;
                };
            };
            job_insert: {
                Args: {
                    p_booked_ends_at: string;
                    p_booked_starts_at: string;
                    p_lead_id: string;
                    p_location: string;
                    p_notes: string;
                    p_offering_id: string;
                    p_person_id: string;
                    p_tenant_id: string;
                };
                Returns: string;
            };
            job_payment_requests_all_paid: {
                Args: {
                    p_engagement_id: string;
                };
                Returns: boolean;
            };
            job_resolve_client: {
                Args: {
                    p_email: string;
                    p_name: string;
                    p_person_id: string;
                    p_phone: string;
                    p_tenant_id: string;
                };
                Returns: {
                    account_id: string;
                    created: boolean;
                    person_id: string;
                }[];
            };
            job_store_client_phone: {
                Args: {
                    p_person_id: string;
                    p_phone: string;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            lead_came_from_follows_client: {
                Args: {
                    p_lead: Database["public"]["Tables"]["leads"]["Row"];
                };
                Returns: undefined;
            };
            lead_client_person: {
                Args: {
                    p_lead: Database["public"]["Tables"]["leads"]["Row"];
                };
                Returns: string;
            };
            lead_phone_key: {
                Args: {
                    p_phone: string;
                };
                Returns: string;
            };
            leave_out_import_waiting_rows: {
                Args: {
                    p_ids: string[];
                };
                Returns: number;
            };
            legal_admin_tenant: {
                Args: never;
                Returns: string;
            };
            legal_document_is_public: {
                Args: {
                    p_name: string;
                };
                Returns: boolean;
            };
            legal_pack_document_back_to_draft: {
                Args: {
                    p_document: string;
                    p_tenant: string;
                };
                Returns: boolean;
            };
            link_auth_user_to_guardian_for_engagement: {
                Args: {
                    p_engagement_id: string;
                };
                Returns: undefined;
            };
            link_auth_user_to_person: {
                Args: {
                    p_person_id: string;
                };
                Returns: undefined;
            };
            link_imported_income: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: number;
            };
            link_my_guardian_accounts: {
                Args: never;
                Returns: number;
            };
            link_my_teacher_login: {
                Args: never;
                Returns: boolean;
            };
            list_admin_quotes: {
                Args: never;
                Returns: Json;
            };
            list_due_appointment_reminders: {
                Args: {
                    p_days_before?: number;
                    p_now?: string;
                };
                Returns: {
                    booking_answer: Json;
                    booking_texts: Json;
                    ends_at: string;
                    engagement_id: string;
                    location: string;
                    offering_name: string;
                    person_id: string;
                    recipient_email: string;
                    recipient_name: string;
                    recipient_person_id: string;
                    starts_at: string;
                    tenant_id: string;
                    video_link: string;
                }[];
            };
            list_due_quote_nudges: {
                Args: {
                    p_after_days?: number;
                    p_now?: string;
                    p_window_days?: number;
                };
                Returns: {
                    currency: string;
                    public_token: string;
                    quote_id: string;
                    recipient_email: string;
                    recipient_name: string;
                    shoot_date: string;
                    tenant_id: string;
                    total_minor: number;
                    valid_until: string;
                }[];
            };
            list_due_shoot_emails: {
                Args: {
                    p_now?: string;
                };
                Returns: {
                    email_key: string;
                    engagement_id: string;
                    gallery_url: string;
                    location: string;
                    offering_name: string;
                    recipient_email: string;
                    recipient_name: string;
                    shoot_starts_at: string;
                    tenant_id: string;
                }[];
            };
            log_platform_view: {
                Args: {
                    p_area: string;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            log_sensitive_read: {
                Args: {
                    p_entity_id: string;
                    p_entity_type: string;
                };
                Returns: undefined;
            };
            log_upload: {
                Args: {
                    p_attempt_id: string;
                    p_entry: Json;
                };
                Returns: boolean;
            };
            login_email_status: {
                Args: {
                    p_email: string;
                };
                Returns: string;
            };
            mark_health_fund_paid: {
                Args: {
                    p_app: string;
                };
                Returns: number;
            };
            mark_job_photo_order_sent: {
                Args: {
                    p_order_id: string;
                };
                Returns: Json;
            };
            mark_quote_sent: {
                Args: {
                    p_quote_id: string;
                    p_via: string;
                };
                Returns: Json;
            };
            marketing_optin_by_email: {
                Args: {
                    p_email: string;
                    p_tenant_id: string;
                };
                Returns: {
                    lead_id: string;
                    person_id: string;
                }[];
            };
            marketing_optins: {
                Args: {
                    p_kind: string;
                    p_person_ids: string[];
                    p_tenant_id: string;
                };
                Returns: string[];
            };
            match_payment_screenshot: {
                Args: {
                    p_engagement_id?: string;
                    p_id: string;
                    p_payment_request_id?: string;
                };
                Returns: string;
            };
            move_booking: {
                Args: {
                    p_engagement_id: string;
                    p_new_end: string;
                    p_new_start: string;
                    p_offered_only: boolean;
                    p_old_start: string;
                    p_tenant_id: string;
                };
                Returns: string;
            };
            my_card_account_open: {
                Args: never;
                Returns: boolean;
            };
            my_invoicing_locked_to: {
                Args: never;
                Returns: string;
            };
            my_login_has_password: {
                Args: never;
                Returns: boolean;
            };
            my_private_offer: {
                Args: never;
                Returns: {
                    monthly_agorot: number;
                    step_agorot: number;
                    step_months: number;
                }[];
            };
            my_setup_call: {
                Args: never;
                Returns: {
                    booking_texts: Json;
                    comes_off_plan: boolean;
                    currency: string;
                    duration_mins: number;
                    email: string;
                    free_code: string;
                    name: string;
                    offering_id: string;
                    price_minor: number;
                    subdomain: string;
                }[];
            };
            my_setup_call_credit: {
                Args: never;
                Returns: number;
            };
            my_setup_offer: {
                Args: never;
                Returns: {
                    card_last4: string;
                    charge_status: string;
                    chosen_part: string;
                    expires_at: string;
                    help_parts: string[];
                    kind: string;
                    price_agorot: number;
                    refund_agorot: number;
                    status: string;
                }[];
            };
            my_studio_deletion: {
                Args: never;
                Returns: Json;
            };
            my_studio_subscription: {
                Args: never;
                Returns: {
                    billing_interval: string;
                    cancel_at_period_end: boolean;
                    card_expiry: string;
                    card_last4: string;
                    card_saved_at: string;
                    failed_attempts: number;
                    founder: boolean;
                    free_until: string;
                    had_plan_before: boolean;
                    has_subscription: boolean;
                    help_paid_agorot: number;
                    help_parts: string[];
                    joining_price_until: string;
                    last_payment_agorot: number;
                    last_payment_at: string;
                    last_payment_status: string;
                    monthly_amount_agorot: number;
                    next_charge_on: string;
                    paid_through: string;
                    pending_interval: string;
                    setup_included: boolean;
                    signup_trial_ends_at: string;
                    sub_status: string;
                    trial_ends_at: string;
                }[];
            };
            name_client_import_batch: {
                Args: {
                    p_batch_ids: string[];
                    p_file_name: string;
                    p_mapping: Json;
                    p_sheet_name: string;
                };
                Returns: number;
            };
            name_finance_import_batch: {
                Args: {
                    p_batch_id: string;
                    p_file_name: string;
                    p_mapping: Json;
                    p_sheet_name: string;
                };
                Returns: number;
            };
            osek_patur_email_facts: {
                Args: never;
                Returns: {
                    facts: Json;
                    tenant_id: string;
                }[];
            };
            own_column_key: {
                Args: {
                    p_name: string;
                };
                Returns: string;
            };
            own_column_looks_private: {
                Args: {
                    p_name: string;
                };
                Returns: boolean;
            };
            own_columns_join: {
                Args: {
                    p_keep: string;
                    p_merge: string;
                };
                Returns: Json;
            };
            own_value_keep: {
                Args: {
                    p_batch_id: string;
                    p_column_id: string;
                    p_person_id: string;
                    p_tenant_id: string;
                    p_value: string;
                };
                Returns: string;
            };
            pay_through_engagement_id: {
                Args: {
                    p_person_id: string;
                };
                Returns: string;
            };
            payment_provider_switch_allowed: {
                Args: {
                    p_new_invoicing: string;
                    p_new_payment: string;
                    p_old_invoicing: string;
                    p_old_payment: string;
                };
                Returns: boolean;
            };
            photo_shop_is_admin: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: boolean;
            };
            photo_shop_is_client: {
                Args: {
                    p_engagement_id: string;
                };
                Returns: boolean;
            };
            photo_shop_prefill: {
                Args: {
                    p_engagement_id: string;
                };
                Returns: Json;
            };
            pick_active_consent_template: {
                Args: {
                    p_language?: string;
                    p_person_id: string;
                    p_tenant_id: string;
                };
                Returns: {
                    audience: string | null;
                    content: string;
                    created_at: string;
                    id: string;
                    language: string | null;
                    lawyer_reviewed_at: string | null;
                    lawyer_reviewed_by: string | null;
                    name: string;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                    version: number;
                    version_hash: string;
                }[];
                SetofOptions: {
                    from: "*";
                    to: "consent_templates";
                    isOneToOne: false;
                    isSetofReturn: true;
                };
            };
            place_guest_shop_order: {
                Args: {
                    p_email: string;
                    p_lines: Json;
                    p_name: string;
                    p_pay_by_cash: boolean;
                    p_phone: string;
                    p_tenant_id: string;
                };
                Returns: Json;
            };
            place_shop_order: {
                Args: {
                    p_lines: Json;
                    p_person_id?: string;
                };
                Returns: Json;
            };
            platform_access_should_log: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: boolean;
            };
            platform_billing_overview: {
                Args: never;
                Returns: {
                    card_last4: string;
                    failed_attempts: number;
                    founder: boolean;
                    free_until: string;
                    last_paid_month: string;
                    monthly_amount_agorot: number;
                    name: string;
                    next_charge_on: string;
                    sub_status: string;
                    subdomain: string;
                    tenant_id: string;
                    trial_ends_at: string;
                }[];
            };
            platform_billing_status: {
                Args: never;
                Returns: {
                    charging_enabled: boolean;
                    keys_saved: boolean;
                    keys_saved_at: string;
                }[];
            };
            platform_child_package: {
                Args: never;
                Returns: string;
            };
            platform_founder_offer: {
                Args: never;
                Returns: {
                    free_call: boolean;
                    free_until: string;
                    monthly_agorot: number;
                    places: number;
                    used: number;
                }[];
            };
            platform_founder_places: {
                Args: never;
                Returns: {
                    call: string;
                    call_at: string;
                    code: string;
                    email: string;
                    free_call: boolean;
                    free_until: string;
                    id: string;
                    invited_at: string;
                    last_day: string;
                    running: boolean;
                    studio: string;
                    studio_name: string;
                }[];
            };
            platform_founder_prices: {
                Args: never;
                Returns: {
                    chosen: boolean;
                    ends_on: string;
                    monthly_agorot: number;
                    next_agorot: number;
                    next_ask: boolean;
                    next_months: number;
                    shown_agorot: number;
                    shown_months: number;
                    studio: string;
                    tenant_id: string;
                    told: boolean;
                }[];
            };
            platform_founder_step: {
                Args: never;
                Returns: {
                    step_agorot: number;
                    step_months: number;
                }[];
            };
            platform_retry_studio_deletion: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            platform_save_saved_email: {
                Args: {
                    p_html: string;
                    p_id: string;
                    p_lang: string;
                    p_name: string;
                    p_subject: string;
                };
                Returns: string;
            };
            platform_saved_email_people: {
                Args: {
                    p_email_id: string;
                    p_people?: Json;
                };
                Returns: Json;
            };
            platform_saved_emails: {
                Args: never;
                Returns: Json;
            };
            platform_send_saved_email: {
                Args: {
                    p_agreed?: string;
                    p_email_id: string;
                    p_lang: string;
                    p_people?: Json;
                };
                Returns: number;
            };
            platform_set_feature_override: {
                Args: {
                    p_enabled: boolean;
                    p_feature_key: string;
                    p_note?: string;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            platform_set_free_until: {
                Args: {
                    p_day: string;
                    p_tenant_id: string;
                };
                Returns: string;
            };
            platform_set_studio_deletion: {
                Args: {
                    p_on: boolean;
                };
                Returns: undefined;
            };
            platform_set_studio_deletion_keep: {
                Args: {
                    p_keep: boolean;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            platform_setup_call_choices: {
                Args: never;
                Returns: {
                    booking_texts: Json;
                    chosen: boolean;
                    currency: string;
                    name: string;
                    offering_id: string;
                    price_minor: number;
                }[];
            };
            platform_stop_saved_email: {
                Args: {
                    p_email_id: string;
                };
                Returns: number;
            };
            platform_studio_copy_opened: {
                Args: never;
                Returns: undefined;
            };
            platform_studio_copy_test_again: {
                Args: never;
                Returns: undefined;
            };
            platform_studio_deletions: {
                Args: never;
                Returns: Json;
            };
            platform_studio_emails: {
                Args: never;
                Returns: Json;
            };
            platform_studio_nothing_paid: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            platform_support_auth_user_id: {
                Args: {
                    p_email: string;
                };
                Returns: string;
            };
            platform_tenant_feature_states: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: {
                    default_on: boolean;
                    description: string;
                    effective: boolean;
                    feature_key: string;
                    feature_set: string;
                    override_enabled: boolean;
                    override_note: string;
                    profile_gate: string;
                    skin_restriction: string;
                    tier_minimum: Database["public"]["Enums"]["tenant_plan"];
                }[];
            };
            preview_marketing_optins: {
                Args: {
                    p_person_ids: string[];
                };
                Returns: string[];
            };
            preview_notification_blast_recipients: {
                Args: {
                    p_account_id?: string;
                    p_category_id?: string;
                    p_offering_id?: string;
                    p_recipient_query?: string;
                    p_scope: string;
                };
                Returns: {
                    account_member_id: string;
                    account_name: string;
                    class_names: string;
                    person_id: string;
                    recipient_email: string;
                    recipient_name: string;
                }[];
            };
            preview_people_blast_recipients: {
                Args: {
                    p_person_ids: string[];
                };
                Returns: {
                    account_member_id: string;
                    account_name: string;
                    class_names: string;
                    person_id: string;
                    recipient_email: string;
                    recipient_name: string;
                }[];
            };
            private_offer_by_code: {
                Args: {
                    p_code: string;
                };
                Returns: {
                    free_call: boolean;
                    monthly_agorot: number;
                    step_agorot: number;
                    step_months: number;
                }[];
            };
            private_offer_for_studio: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: {
                    monthly_agorot: number;
                    step_agorot: number;
                    step_months: number;
                }[];
            };
            provision_studio: {
                Args: {
                    p_accent_color?: string;
                    p_country?: string;
                    p_currency?: string;
                    p_invoicing_provider?: string;
                    p_language_default?: string;
                    p_name: string;
                    p_owner_email: string;
                    p_payment_provider?: string;
                    p_phone_region?: string;
                    p_plan: string;
                    p_primary_color?: string;
                    p_subdomain: string;
                    p_vertical: string;
                };
                Returns: string;
            };
            provision_tenant: {
                Args: {
                    p_name: string;
                    p_owner_email?: string;
                    p_owner_id?: string;
                    p_plan: string;
                    p_subdomain: string;
                    p_vertical: string;
                };
                Returns: string;
            };
            purge_expired_lead_form_invites: {
                Args: never;
                Returns: number;
            };
            quote_assert_tenant_admin: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            quote_client_contact: {
                Args: {
                    p_quote_id: string;
                };
                Returns: {
                    client_email: string;
                    client_name: string;
                    client_phone: string;
                }[];
            };
            quote_deposit_minor: {
                Args: {
                    p_deposit_percent: number;
                    p_total_minor: number;
                };
                Returns: number;
            };
            quote_job_offering_id: {
                Args: {
                    p_quote_id: string;
                };
                Returns: string;
            };
            quote_lines_json: {
                Args: {
                    p_quote_id: string;
                };
                Returns: Json;
            };
            quote_recalc_totals: {
                Args: {
                    p_quote_id: string;
                };
                Returns: undefined;
            };
            receipt_details_of: {
                Args: {
                    p_person_id: string;
                    p_tenant_id: string;
                };
                Returns: Json;
            };
            record_consents: {
                Args: {
                    p_engagement_id?: string;
                    p_items: Json;
                    p_person_id: string;
                    p_source: string;
                    p_tenant_id: string;
                    p_wording_version: string;
                };
                Returns: number;
            };
            record_import_sheet_use: {
                Args: {
                    p_batches?: Json;
                    p_id: string;
                    p_result?: Json;
                    p_tab_mappings?: Json;
                };
                Returns: undefined;
            };
            record_job_request_part: {
                Args: {
                    p_actor: string;
                    p_amount_minor: number;
                    p_description: string;
                    p_method: string;
                    p_paid_at: string;
                    p_request_id: string;
                };
                Returns: Json;
            };
            record_legal_acceptance: {
                Args: {
                    p_documents: string[];
                    p_engagement_id?: string;
                    p_language?: string;
                    p_role?: string;
                    p_tenant_id: string;
                    p_version: string;
                };
                Returns: number;
            };
            refresh_studio_daily_stats: {
                Args: never;
                Returns: number;
            };
            release_job_gallery: {
                Args: {
                    p_engagement_id: string;
                    p_release?: boolean;
                };
                Returns: Json;
            };
            release_scheduling_hold: {
                Args: {
                    p_hold_id: string;
                };
                Returns: undefined;
            };
            release_stale_shop_orders: {
                Args: never;
                Returns: number;
            };
            remember_client_names: {
                Args: {
                    p_names: Json;
                };
                Returns: number;
            };
            remove_health_fund_visit: {
                Args: {
                    p_visit_id: string;
                };
                Returns: undefined;
            };
            replace_import_sheet: {
                Args: {
                    p_content_type?: string;
                    p_file_name: string;
                    p_fingerprint: string;
                    p_id: string;
                    p_size_bytes: number;
                };
                Returns: Json;
            };
            replace_tenant_scheduling_hours: {
                Args: {
                    p_hours: Json;
                };
                Returns: undefined;
            };
            request_age_review_engagement: {
                Args: {
                    p_note: string;
                    p_offering_id: string;
                    p_person_id: string;
                    p_season_id: string;
                };
                Returns: Json;
            };
            request_class_card_extension: {
                Args: {
                    p_card_id: string;
                };
                Returns: {
                    account_id: string | null;
                    card_type_id: string;
                    class_count: number;
                    created_at: string;
                    created_by: string | null;
                    currency: string;
                    extended_at: string | null;
                    extension_requested_at: string | null;
                    id: string;
                    name: string;
                    payment_id: string | null;
                    person_id: string;
                    price_minor: number;
                    starts_on: string | null;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                    valid_until: string | null;
                };
                SetofOptions: {
                    from: "*";
                    to: "class_cards";
                    isOneToOne: true;
                    isSetofReturn: false;
                };
            };
            resolve_cash_note: {
                Args: {
                    p_note_id: string;
                    p_outcome: string;
                    p_payment_id?: string;
                };
                Returns: {
                    amount_minor: number | null;
                    created_at: string;
                    currency: string;
                    id: string;
                    note: string | null;
                    offering_id: string;
                    payment_id: string | null;
                    person_id: string;
                    recorded_by: string | null;
                    resolved_at: string | null;
                    resolved_by: string | null;
                    session_date: string;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                };
                SetofOptions: {
                    from: "*";
                    to: "class_cash_notes";
                    isOneToOne: true;
                    isSetofReturn: false;
                };
            };
            resolve_engagement_billing_account: {
                Args: {
                    p_student_person_id: string;
                    p_tenant_id: string;
                };
                Returns: string;
            };
            resolve_engagement_guardian: {
                Args: {
                    p_engagement_id: string;
                };
                Returns: {
                    account_id: string;
                    guardian_email: string;
                    guardian_name: string;
                    guardian_person_id: string;
                    student_person_id: string;
                }[];
            };
            resolve_notification_blast_recipients: {
                Args: {
                    p_account_id?: string;
                    p_category_id?: string;
                    p_offering_id?: string;
                    p_recipient_query?: string;
                    p_scope: string;
                    p_tenant_id: string;
                };
                Returns: {
                    account_member_id: string;
                    account_name: string;
                    class_names: string;
                    person_id: string;
                    recipient_email: string;
                    recipient_name: string;
                }[];
            };
            resolve_people_blast_recipients: {
                Args: {
                    p_person_ids: string[];
                    p_tenant_id: string;
                };
                Returns: {
                    account_member_id: string;
                    account_name: string;
                    class_names: string;
                    person_id: string;
                    recipient_email: string;
                    recipient_name: string;
                }[];
            };
            revert_tenant_legal_document: {
                Args: {
                    p_document: string;
                };
                Returns: boolean;
            };
            rotate_grow_webhook_key: {
                Args: never;
                Returns: string;
            };
            save_client_receipt_detail: {
                Args: {
                    p_field: string;
                    p_person_id: string;
                    p_value: string;
                };
                Returns: Json;
            };
            save_grow_webhook_secret: {
                Args: {
                    p_secret: string;
                };
                Returns: undefined;
            };
            save_icount_webhook_secret: {
                Args: {
                    p_secret: string;
                };
                Returns: undefined;
            };
            save_import_sheet: {
                Args: {
                    p_content_type?: string;
                    p_file_name: string;
                    p_fingerprint: string;
                    p_kind: string;
                    p_size_bytes: number;
                };
                Returns: Json;
            };
            save_imported_income_comment: {
                Args: {
                    p_comment: string;
                    p_income_id: string;
                };
                Returns: undefined;
            };
            save_imported_income_email: {
                Args: {
                    p_email: string;
                    p_income_id: string;
                };
                Returns: Json;
            };
            save_imported_income_method: {
                Args: {
                    p_income_id: string;
                    p_method: string;
                };
                Returns: undefined;
            };
            save_imported_income_send: {
                Args: {
                    p_income_ids: string[];
                    p_send: boolean;
                };
                Returns: number;
            };
            save_job_photo_shop: {
                Args: {
                    p_engagement_id: string;
                    p_settings: Json;
                };
                Returns: Json;
            };
            save_job_photo_shop_smugmug_check: {
                Args: {
                    p_actor_id: string;
                    p_album_key: string;
                    p_album_name: string;
                    p_check: Json;
                    p_engagement_id: string;
                    p_photos: Json;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            save_opened_takbull_account: {
                Args: {
                    p_actor_id: string;
                    p_api_key: string;
                    p_api_secret: string;
                    p_merchant_id: string;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            save_platform_founder_free_until: {
                Args: {
                    p_day: string;
                };
                Returns: undefined;
            };
            save_platform_founder_offer: {
                Args: {
                    p_monthly_agorot: number;
                    p_places: number;
                };
                Returns: undefined;
            };
            save_platform_founder_step: {
                Args: {
                    p_step_agorot: number;
                    p_step_months: number;
                };
                Returns: undefined;
            };
            save_platform_setup_call: {
                Args: {
                    p_offering_id: string;
                };
                Returns: undefined;
            };
            save_platform_studio_email: {
                Args: {
                    p_days: number;
                    p_enabled: boolean;
                    p_hour: number;
                    p_tip: string;
                };
                Returns: undefined;
            };
            save_platform_takbull_credentials: {
                Args: {
                    p_api_key: string;
                    p_api_secret: string;
                };
                Returns: undefined;
            };
            save_quote: {
                Args: {
                    p_lines: Json;
                    p_quote: Json;
                };
                Returns: string;
            };
            save_shop_product: {
                Args: {
                    p_product: Json;
                };
                Returns: string;
            };
            save_studio_card_token: {
                Args: {
                    p_billing_interval?: string;
                    p_expiry: string;
                    p_last4: string;
                    p_next_charge_on: string;
                    p_setup_included?: boolean;
                    p_tenant_id: string;
                    p_token: string;
                };
                Returns: undefined;
            };
            save_tenant_google_credentials: {
                Args: {
                    p_access_token: string;
                    p_calendar_id: string;
                    p_email: string;
                    p_expires_at: string;
                    p_refresh_token: string;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            save_tenant_grow_credentials: {
                Args: {
                    p_api_key: string;
                    p_page_code: string;
                    p_user_id: string;
                };
                Returns: undefined;
            };
            save_tenant_icount_credentials: {
                Args: {
                    p_api_token: string;
                    p_company_id: string;
                    p_page_id: string;
                };
                Returns: undefined;
            };
            save_tenant_invoice4u_credentials: {
                Args: {
                    p_account_label?: string;
                    p_api_key: string;
                    p_clearing_company_type: string;
                };
                Returns: undefined;
            };
            save_tenant_invoicing_credentials: {
                Args: {
                    p_account_id: string;
                    p_api_key: string;
                    p_secret: string;
                };
                Returns: undefined;
            };
            save_tenant_legal_document: {
                Args: {
                    p_content?: string;
                    p_document: string;
                    p_file_name?: string;
                    p_kind: string;
                    p_language: string;
                    p_storage_path?: string;
                };
                Returns: {
                    content: string | null;
                    document: string;
                    file_name: string | null;
                    id: string;
                    kind: string;
                    language: string;
                    status: string;
                    storage_path: string | null;
                    tenant_id: string;
                    uploaded_at: string;
                    uploaded_by: string | null;
                };
                SetofOptions: {
                    from: "*";
                    to: "tenant_legal_documents";
                    isOneToOne: true;
                    isSetofReturn: false;
                };
            };
            save_tenant_payment_credentials: {
                Args: {
                    p_public_key: string;
                    p_secret_key: string;
                    p_webhook_secret: string;
                };
                Returns: undefined;
            };
            save_tenant_smugmug_access_token: {
                Args: {
                    p_access_secret: string;
                    p_access_token: string;
                    p_actor_id: string;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            save_tenant_smugmug_credentials: {
                Args: {
                    p_api_key: string;
                    p_api_secret: string;
                };
                Returns: undefined;
            };
            save_tenant_takbull_credentials: {
                Args: {
                    p_api_key: string;
                    p_api_secret: string;
                };
                Returns: undefined;
            };
            save_tenant_tranzila_credentials: {
                Args: {
                    p_app_key: string;
                    p_secret_key: string;
                    p_terminal_name: string;
                };
                Returns: undefined;
            };
            save_tenant_yesh_credentials: {
                Args: {
                    p_api_key: string;
                    p_company_id: string;
                };
                Returns: undefined;
            };
            save_tenant_ypay_credentials: {
                Args: {
                    p_account_label?: string;
                    p_client_id: string;
                    p_client_secret: string;
                };
                Returns: undefined;
            };
            search_enrolment_students: {
                Args: {
                    p_limit?: number;
                    p_query: string;
                };
                Returns: Json;
            };
            search_notification_blast_accounts: {
                Args: {
                    p_query: string;
                };
                Returns: {
                    account_id: string;
                    account_name: string;
                    contact_email: string;
                    contact_name: string;
                }[];
            };
            separate_client_import_join: {
                Args: {
                    p_join_id: string;
                };
                Returns: string;
            };
            set_billing_month_amount: {
                Args: {
                    p_amount_minor: number;
                    p_engagement_id: string;
                    p_note?: string;
                    p_period: string;
                };
                Returns: Json;
            };
            set_billing_schedule_amount: {
                Args: {
                    p_amount_minor: number;
                    p_engagement_id: string;
                    p_note?: string;
                };
                Returns: Json;
            };
            set_business_profile: {
                Args: {
                    p_client_booking?: boolean;
                    p_family_accounts?: boolean;
                    p_health_declaration?: boolean;
                    p_payment_flow?: string;
                    p_sports_fitness?: boolean;
                    p_teaches_classes?: boolean;
                    p_tenant_id: string;
                    p_words?: Json;
                };
                Returns: Json;
            };
            set_card_payments_state: {
                Args: {
                    p_state: string;
                    p_tenant_id: string;
                };
                Returns: string;
            };
            set_cash_collected: {
                Args: {
                    p_amount_minor?: number;
                    p_note?: string;
                    p_offering_id: string;
                    p_person_id: string;
                    p_session_date: string;
                };
                Returns: string;
            };
            set_class_attendance: {
                Args: {
                    p_attended: boolean;
                    p_offering_id: string;
                    p_person_ids: string[];
                    p_session_date: string;
                };
                Returns: number;
            };
            set_class_card_visit_status: {
                Args: {
                    p_status: string;
                    p_visit_id: string;
                };
                Returns: {
                    card_id: string;
                    created_at: string;
                    created_by: string | null;
                    id: string;
                    offering_id: string;
                    person_id: string;
                    session_date: string;
                    starts_at: string;
                    status: string;
                    tenant_id: string;
                    updated_at: string;
                    walk_in: boolean;
                };
                SetofOptions: {
                    from: "*";
                    to: "class_card_visits";
                    isOneToOne: true;
                    isSetofReturn: false;
                };
            };
            set_client_no_receipts: {
                Args: {
                    p_income_id?: string;
                    p_on: boolean;
                    p_person_id?: string;
                };
                Returns: undefined;
            };
            set_consent_template_lawyer_reviewed: {
                Args: {
                    p_reviewed: boolean;
                    p_template_id: string;
                };
                Returns: boolean;
            };
            set_feature_optout: {
                Args: {
                    p_feature_key: string;
                    p_off: boolean;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            set_founder_next_price: {
                Args: {
                    p_agorot: number;
                    p_ask: boolean;
                    p_months: number;
                    p_tenant_id: string;
                };
                Returns: string;
            };
            set_founder_place_free_until: {
                Args: {
                    p_day: string;
                    p_id: string;
                };
                Returns: undefined;
            };
            set_imported_income_client: {
                Args: {
                    p_income_id: string;
                    p_person_id: string;
                };
                Returns: number;
            };
            set_my_plan_cancelled: {
                Args: {
                    p_cancel: boolean;
                };
                Returns: undefined;
            };
            set_my_plan_interval: {
                Args: {
                    p_interval: string;
                };
                Returns: undefined;
            };
            set_osek_patur_emails: {
                Args: {
                    p_on: boolean;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            set_own_monthly_price: {
                Args: {
                    p_monthly_minor: number;
                    p_note?: string;
                    p_person_ids: string[];
                    p_upfront_minor?: number;
                };
                Returns: number;
            };
            set_platform_charging: {
                Args: {
                    p_enabled: boolean;
                };
                Returns: undefined;
            };
            set_platform_child_package: {
                Args: {
                    p_package_id: string;
                };
                Returns: undefined;
            };
            set_setup_first: {
                Args: {
                    p_first: string;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            set_setup_step_skipped: {
                Args: {
                    p_skipped: boolean;
                    p_step: string;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            set_shop_order_status: {
                Args: {
                    p_order_id: string;
                    p_status: string;
                };
                Returns: string;
            };
            set_studio_tips: {
                Args: {
                    p_on: boolean;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            set_tenant_assistant_studio_data: {
                Args: {
                    p_on: boolean;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            set_tenant_early_features: {
                Args: {
                    p_on: boolean;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            set_tenant_smugmug_oauth_pending: {
                Args: {
                    p_pending: string;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            settle_card_accounts: {
                Args: never;
                Returns: {
                    change: string;
                    merchant_id: string;
                    name: string;
                    tenant_id: string;
                }[];
            };
            setup_call_credit_for: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: {
                    amount_agorot: number;
                    payment_id: string;
                }[];
            };
            sign_waiver: {
                Args: {
                    p_accept_language: string;
                    p_account_member_id: string;
                    p_actor_id: string;
                    p_consent_template_id: string;
                    p_consent_version: number;
                    p_consent_version_hash: string;
                    p_guardian_confirmed?: boolean;
                    p_hmac_key_version: number;
                    p_id: string;
                    p_idempotency_key: string;
                    p_ip_address: unknown;
                    p_offering_id?: string;
                    p_otp_verify_sid: string;
                    p_pdf_sha256: string;
                    p_pdf_storage_path: string;
                    p_person_id: string;
                    p_record_hmac: string;
                    p_signature_method: string;
                    p_signed_at: string;
                    p_signed_by_email: string;
                    p_signed_by_name: string;
                    p_signed_by_role: string;
                    p_signer_details?: Json;
                    p_tenant_id: string;
                    p_user_agent: string;
                    p_viewed_at: string;
                    p_wording_snapshot: string;
                };
                Returns: string;
            };
            site_bar_click_totals: {
                Args: never;
                Returns: {
                    clicks: number;
                    key: string;
                    lang: string;
                    page: string;
                    version: number;
                }[];
            };
            smugmug_admin_tenant_id: {
                Args: never;
                Returns: string;
            };
            start_class_card_purchase: {
                Args: {
                    p_card_type_id: string;
                    p_person_id?: string;
                };
                Returns: Json;
            };
            studio_deletion_close: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: boolean;
            };
            studio_deletion_due: {
                Args: never;
                Returns: {
                    files: Json;
                    hold: string;
                    language: string;
                    name: string;
                    paid_before: boolean;
                    reason: string;
                    steps: Json;
                    stopped_at: string;
                    switched_on: boolean;
                    tenant_id: string;
                }[];
            };
            studio_deletion_files_left: {
                Args: never;
                Returns: Json;
            };
            studio_deletion_purge: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: Json;
            };
            studio_email_facts: {
                Args: never;
                Returns: {
                    admin_email: string;
                    admin_name: string;
                    custom_domain: string;
                    is_open: boolean;
                    joined_at: string;
                    language: string;
                    name: string;
                    not_delivered: Json;
                    sent: Json;
                    setup: Json;
                    shared_lead: boolean;
                    subdomain: string;
                    tenant_id: string;
                    tips_on: boolean;
                }[];
            };
            studio_feature_states: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: {
                    description: string;
                    feature_key: string;
                    feature_set: string;
                    is_on: boolean;
                }[];
            };
            studio_files_password: {
                Args: {
                    p_files_id: string;
                };
                Returns: string;
            };
            studio_help_paid_agorot: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: number;
            };
            studio_offers_coupons: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: boolean;
            };
            studio_paid_between: {
                Args: {
                    p_from: string;
                    p_tenant_id: string;
                    p_to: string;
                };
                Returns: number;
            };
            studio_purge_running: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: boolean;
            };
            studio_taking_new_bookings: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: boolean;
            };
            switch_off_agent_link: {
                Args: {
                    p_id: string;
                };
                Returns: boolean;
            };
            take_back_released_booking: {
                Args: {
                    p_engagement_id: string;
                    p_tenant_id: string;
                };
                Returns: string;
            };
            tenant_early_features: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: boolean;
            };
            tenant_has_succeeded_payment: {
                Args: {
                    p_tenant_id: string;
                };
                Returns: boolean;
            };
            tenant_smugmug_status: {
                Args: never;
                Returns: {
                    connected: boolean;
                    connected_at: string;
                    has_keys: boolean;
                    keys_updated_at: string;
                }[];
            };
            tenant_takbull_connected: {
                Args: never;
                Returns: boolean;
            };
            undo_client_import: {
                Args: {
                    p_batch_id: string;
                };
                Returns: Json;
            };
            undo_finance_import: {
                Args: {
                    p_batch_id: string;
                };
                Returns: Json;
            };
            update_tenant_google_access_token: {
                Args: {
                    p_access_token: string;
                    p_expires_at: string;
                    p_tenant_id: string;
                };
                Returns: undefined;
            };
            upload_log_clean_text: {
                Args: {
                    p_max: number;
                    p_text: string;
                };
                Returns: string;
            };
            use_agent_link: {
                Args: {
                    p_daily_limit: number;
                    p_key_hash: string;
                };
                Returns: {
                    allowed: boolean;
                    link_id: string;
                    show_names: boolean;
                    tenant_id: string;
                }[];
            };
        };
        Enums: {
            tenant_plan: "essential" | "professional";
        };
        CompositeTypes: {
            [_ in never]: never;
        };
    };
};
type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;
type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];
export type Tables<DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"]) | {
    schema: keyof DatabaseWithoutInternals;
}, TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] & DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"]) : never = never> = DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] & DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
    Row: infer R;
} ? R : never : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"]) ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
    Row: infer R;
} ? R : never : never;
export type TablesInsert<DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | {
    schema: keyof DatabaseWithoutInternals;
}, TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] : never = never> = DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
    Insert: infer I;
} ? I : never : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
    Insert: infer I;
} ? I : never : never;
export type TablesUpdate<DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | {
    schema: keyof DatabaseWithoutInternals;
}, TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] : never = never> = DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
    Update: infer U;
} ? U : never : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
    Update: infer U;
} ? U : never : never;
export type Enums<DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"] | {
    schema: keyof DatabaseWithoutInternals;
}, EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"] : never = never> = DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName] : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"] ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions] : never;
export type CompositeTypes<PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"] | {
    schema: keyof DatabaseWithoutInternals;
}, CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"] : never = never> = PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName] : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"] ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions] : never;
export declare const Constants: {
    readonly graphql_public: {
        readonly Enums: {};
    };
    readonly public: {
        readonly Enums: {
            readonly tenant_plan: readonly ["essential", "professional"];
        };
    };
};
export {};
//# sourceMappingURL=database.types.d.ts.map