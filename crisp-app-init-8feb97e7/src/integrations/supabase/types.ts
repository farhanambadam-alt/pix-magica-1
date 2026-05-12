export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string
          actor: string | null
          created_at: string
          id: string
          payload: Json | null
          studio_id: string | null
        }
        Insert: {
          action: string
          actor?: string | null
          created_at?: string
          id?: string
          payload?: Json | null
          studio_id?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          created_at?: string
          id?: string
          payload?: Json | null
          studio_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_studio_id_fkey"
            columns: ["studio_id"]
            isOneToOne: false
            referencedRelation: "studios"
            referencedColumns: ["id"]
          },
        ]
      }
      cleanup_runs: {
        Row: {
          deleted: number
          duration_ms: number
          errors: Json
          id: string
          ran_at: string
          scanned: number
          skipped: boolean
        }
        Insert: {
          deleted?: number
          duration_ms?: number
          errors?: Json
          id?: string
          ran_at?: string
          scanned?: number
          skipped?: boolean
        }
        Update: {
          deleted?: number
          duration_ms?: number
          errors?: Json
          id?: string
          ran_at?: string
          scanned?: number
          skipped?: boolean
        }
        Relationships: []
      }
      contest_participants: {
        Row: {
          display_name: string
          event_id: string
          guest_session_id: string
          id: string
          joined_at: string
          left_at: string | null
          upi_id: string | null
        }
        Insert: {
          display_name: string
          event_id: string
          guest_session_id: string
          id?: string
          joined_at?: string
          left_at?: string | null
          upi_id?: string | null
        }
        Update: {
          display_name?: string
          event_id?: string
          guest_session_id?: string
          id?: string
          joined_at?: string
          left_at?: string | null
          upi_id?: string | null
        }
        Relationships: []
      }
      event_cleanup_runs: {
        Row: {
          deleted_files_count: number
          deleted_records_count: number
          duration_ms: number
          errors: Json
          event_id: string
          id: string
          ok: boolean
          ran_at: string
          rekognition_faces_deleted: number
          studio_id: string | null
        }
        Insert: {
          deleted_files_count?: number
          deleted_records_count?: number
          duration_ms?: number
          errors?: Json
          event_id: string
          id?: string
          ok?: boolean
          ran_at?: string
          rekognition_faces_deleted?: number
          studio_id?: string | null
        }
        Update: {
          deleted_files_count?: number
          deleted_records_count?: number
          duration_ms?: number
          errors?: Json
          event_id?: string
          id?: string
          ok?: boolean
          ran_at?: string
          rekognition_faces_deleted?: number
          studio_id?: string | null
        }
        Relationships: []
      }
      event_photos: {
        Row: {
          event_id: string
          featured: boolean
          file_hash: string | null
          height: number | null
          hidden: boolean
          id: string
          no_face: boolean
          process_attempts: number
          process_error: string | null
          processing_status: string
          r2_key: string
          ratio: number | null
          searchable: boolean
          studio_id: string
          thumb_r2_key: string | null
          uploaded_at: string
          width: number | null
        }
        Insert: {
          event_id: string
          featured?: boolean
          file_hash?: string | null
          height?: number | null
          hidden?: boolean
          id?: string
          no_face?: boolean
          process_attempts?: number
          process_error?: string | null
          processing_status?: string
          r2_key: string
          ratio?: number | null
          searchable?: boolean
          studio_id: string
          thumb_r2_key?: string | null
          uploaded_at?: string
          width?: number | null
        }
        Update: {
          event_id?: string
          featured?: boolean
          file_hash?: string | null
          height?: number | null
          hidden?: boolean
          id?: string
          no_face?: boolean
          process_attempts?: number
          process_error?: string | null
          processing_status?: string
          r2_key?: string
          ratio?: number | null
          searchable?: boolean
          studio_id?: string
          thumb_r2_key?: string | null
          uploaded_at?: string
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "event_photos_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_photos_studio_id_fkey"
            columns: ["studio_id"]
            isOneToOne: false
            referencedRelation: "studios"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          city: string | null
          cleanup_completed_at: string | null
          client_name: string | null
          contest_ends_at: string | null
          contest_frozen: boolean
          contest_frozen_at: string | null
          contest_pool_percent: number
          cover_url: string | null
          created_at: string
          end_date: string | null
          ends_at: string | null
          event_date: string | null
          expires_at: string | null
          id: string
          monetization_mode: Database["public"]["Enums"]["monetization_mode"]
          name: string
          pricing: Json
          prize_image_url: string | null
          prize_title: string | null
          starts_at: string | null
          status: Database["public"]["Enums"]["event_status"]
          studio_id: string
          tagline: string | null
          updated_at: string
          venue: string | null
          watermark_enabled: boolean
        }
        Insert: {
          city?: string | null
          cleanup_completed_at?: string | null
          client_name?: string | null
          contest_ends_at?: string | null
          contest_frozen?: boolean
          contest_frozen_at?: string | null
          contest_pool_percent?: number
          cover_url?: string | null
          created_at?: string
          end_date?: string | null
          ends_at?: string | null
          event_date?: string | null
          expires_at?: string | null
          id?: string
          monetization_mode?: Database["public"]["Enums"]["monetization_mode"]
          name: string
          pricing?: Json
          prize_image_url?: string | null
          prize_title?: string | null
          starts_at?: string | null
          status?: Database["public"]["Enums"]["event_status"]
          studio_id: string
          tagline?: string | null
          updated_at?: string
          venue?: string | null
          watermark_enabled?: boolean
        }
        Update: {
          city?: string | null
          cleanup_completed_at?: string | null
          client_name?: string | null
          contest_ends_at?: string | null
          contest_frozen?: boolean
          contest_frozen_at?: string | null
          contest_pool_percent?: number
          cover_url?: string | null
          created_at?: string
          end_date?: string | null
          ends_at?: string | null
          event_date?: string | null
          expires_at?: string | null
          id?: string
          monetization_mode?: Database["public"]["Enums"]["monetization_mode"]
          name?: string
          pricing?: Json
          prize_image_url?: string | null
          prize_title?: string | null
          starts_at?: string | null
          status?: Database["public"]["Enums"]["event_status"]
          studio_id?: string
          tagline?: string | null
          updated_at?: string
          venue?: string | null
          watermark_enabled?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "events_studio_id_fkey"
            columns: ["studio_id"]
            isOneToOne: false
            referencedRelation: "studios"
            referencedColumns: ["id"]
          },
        ]
      }
      guest_face_identity: {
        Row: {
          created_at: string
          enroll_confidence: number | null
          enroll_sharpness: number | null
          event_id: string
          guest_session_id: string
          id: string
          rk_face_id: string
          studio_id: string
        }
        Insert: {
          created_at?: string
          enroll_confidence?: number | null
          enroll_sharpness?: number | null
          event_id: string
          guest_session_id: string
          id?: string
          rk_face_id: string
          studio_id: string
        }
        Update: {
          created_at?: string
          enroll_confidence?: number | null
          enroll_sharpness?: number | null
          event_id?: string
          guest_session_id?: string
          id?: string
          rk_face_id?: string
          studio_id?: string
        }
        Relationships: []
      }
      guest_face_matches: {
        Row: {
          event_id: string
          guest_session_id: string
          id: string
          matched_at: string
          photo_id: string
          similarity: number
        }
        Insert: {
          event_id: string
          guest_session_id: string
          id?: string
          matched_at?: string
          photo_id: string
          similarity: number
        }
        Update: {
          event_id?: string
          guest_session_id?: string
          id?: string
          matched_at?: string
          photo_id?: string
          similarity?: number
        }
        Relationships: [
          {
            foreignKeyName: "guest_face_matches_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guest_face_matches_guest_session_id_fkey"
            columns: ["guest_session_id"]
            isOneToOne: false
            referencedRelation: "guest_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guest_face_matches_photo_id_fkey"
            columns: ["photo_id"]
            isOneToOne: false
            referencedRelation: "event_photos"
            referencedColumns: ["id"]
          },
        ]
      }
      guest_sessions: {
        Row: {
          created_at: string
          device_cookie: string
          display_name: string | null
          event_id: string
          id: string
          identity_id: string | null
          last_seen_at: string
          selfie_descriptor: string | null
        }
        Insert: {
          created_at?: string
          device_cookie: string
          display_name?: string | null
          event_id: string
          id?: string
          identity_id?: string | null
          last_seen_at?: string
          selfie_descriptor?: string | null
        }
        Update: {
          created_at?: string
          device_cookie?: string
          display_name?: string | null
          event_id?: string
          id?: string
          identity_id?: string | null
          last_seen_at?: string
          selfie_descriptor?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "guest_sessions_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      photo_face_descriptors: {
        Row: {
          bbox: Json | null
          created_at: string
          descriptor: string
          event_id: string
          face_index: number
          id: string
          photo_id: string
          studio_id: string
        }
        Insert: {
          bbox?: Json | null
          created_at?: string
          descriptor: string
          event_id: string
          face_index?: number
          id?: string
          photo_id: string
          studio_id: string
        }
        Update: {
          bbox?: Json | null
          created_at?: string
          descriptor?: string
          event_id?: string
          face_index?: number
          id?: string
          photo_id?: string
          studio_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "photo_face_descriptors_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "photo_face_descriptors_photo_id_fkey"
            columns: ["photo_id"]
            isOneToOne: false
            referencedRelation: "event_photos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "photo_face_descriptors_studio_id_fkey"
            columns: ["studio_id"]
            isOneToOne: false
            referencedRelation: "studios"
            referencedColumns: ["id"]
          },
        ]
      }
      photo_faces: {
        Row: {
          box_height: number | null
          box_width: number | null
          box_x: number | null
          box_y: number | null
          confidence_score: number | null
          created_at: string
          event_id: string
          face_index: number
          id: string
          photo_id: string
          rk_external_id: string | null
          rk_face_id: string | null
          rk_image_id: string | null
          studio_id: string
        }
        Insert: {
          box_height?: number | null
          box_width?: number | null
          box_x?: number | null
          box_y?: number | null
          confidence_score?: number | null
          created_at?: string
          event_id: string
          face_index?: number
          id?: string
          photo_id: string
          rk_external_id?: string | null
          rk_face_id?: string | null
          rk_image_id?: string | null
          studio_id: string
        }
        Update: {
          box_height?: number | null
          box_width?: number | null
          box_x?: number | null
          box_y?: number | null
          confidence_score?: number | null
          created_at?: string
          event_id?: string
          face_index?: number
          id?: string
          photo_id?: string
          rk_external_id?: string | null
          rk_face_id?: string | null
          rk_image_id?: string | null
          studio_id?: string
        }
        Relationships: []
      }
      photo_likes: {
        Row: {
          event_id: string
          id: string
          liked_at: string
          liker_session_id: string
          shared_photo_id: string
        }
        Insert: {
          event_id: string
          id?: string
          liked_at?: string
          liker_session_id: string
          shared_photo_id: string
        }
        Update: {
          event_id?: string
          id?: string
          liked_at?: string
          liker_session_id?: string
          shared_photo_id?: string
        }
        Relationships: []
      }
      prize_payouts: {
        Row: {
          cash_amount_inr: number
          event_id: string
          finalized_at: string
          id: string
          paid_at: string | null
          prize_image_url: string | null
          prize_title: string | null
          status: string
          studio_id: string
          winner_display_name: string | null
          winner_session_id: string | null
          winner_upi_id: string | null
        }
        Insert: {
          cash_amount_inr?: number
          event_id: string
          finalized_at?: string
          id?: string
          paid_at?: string | null
          prize_image_url?: string | null
          prize_title?: string | null
          status?: string
          studio_id: string
          winner_display_name?: string | null
          winner_session_id?: string | null
          winner_upi_id?: string | null
        }
        Update: {
          cash_amount_inr?: number
          event_id?: string
          finalized_at?: string
          id?: string
          paid_at?: string | null
          prize_image_url?: string | null
          prize_title?: string | null
          status?: string
          studio_id?: string
          winner_display_name?: string | null
          winner_session_id?: string | null
          winner_upi_id?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      purchases: {
        Row: {
          amount_inr: number
          cashfree_order_id: string | null
          created_at: string
          event_id: string
          guest_session_id: string
          id: string
          paid_at: string | null
          photo_ids: string[]
          plan: Database["public"]["Enums"]["purchase_plan"]
          status: Database["public"]["Enums"]["purchase_status"]
          studio_id: string
        }
        Insert: {
          amount_inr: number
          cashfree_order_id?: string | null
          created_at?: string
          event_id: string
          guest_session_id: string
          id?: string
          paid_at?: string | null
          photo_ids?: string[]
          plan: Database["public"]["Enums"]["purchase_plan"]
          status?: Database["public"]["Enums"]["purchase_status"]
          studio_id: string
        }
        Update: {
          amount_inr?: number
          cashfree_order_id?: string | null
          created_at?: string
          event_id?: string
          guest_session_id?: string
          id?: string
          paid_at?: string | null
          photo_ids?: string[]
          plan?: Database["public"]["Enums"]["purchase_plan"]
          status?: Database["public"]["Enums"]["purchase_status"]
          studio_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchases_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchases_guest_session_id_fkey"
            columns: ["guest_session_id"]
            isOneToOne: false
            referencedRelation: "guest_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchases_studio_id_fkey"
            columns: ["studio_id"]
            isOneToOne: false
            referencedRelation: "studios"
            referencedColumns: ["id"]
          },
        ]
      }
      rekognition_config: {
        Row: {
          collection_id: string
          created_at: string
          id: string
          studio_id: string | null
        }
        Insert: {
          collection_id: string
          created_at?: string
          id?: string
          studio_id?: string | null
        }
        Update: {
          collection_id?: string
          created_at?: string
          id?: string
          studio_id?: string | null
        }
        Relationships: []
      }
      request_logs: {
        Row: {
          created_at: string
          endpoint: string
          id: string
          identifier: string
        }
        Insert: {
          created_at?: string
          endpoint: string
          id?: string
          identifier: string
        }
        Update: {
          created_at?: string
          endpoint?: string
          id?: string
          identifier?: string
        }
        Relationships: []
      }
      shared_photos: {
        Row: {
          caption: string | null
          event_id: string
          hidden: boolean
          id: string
          photo_id: string
          shared_at: string
          sharer_session_id: string
        }
        Insert: {
          caption?: string | null
          event_id: string
          hidden?: boolean
          id?: string
          photo_id: string
          shared_at?: string
          sharer_session_id: string
        }
        Update: {
          caption?: string | null
          event_id?: string
          hidden?: boolean
          id?: string
          photo_id?: string
          shared_at?: string
          sharer_session_id?: string
        }
        Relationships: []
      }
      studio_portfolio_albums: {
        Row: {
          cover_url: string | null
          created_at: string
          description: string | null
          event_date: string | null
          id: string
          sort_order: number
          studio_id: string
          title: string
          updated_at: string
        }
        Insert: {
          cover_url?: string | null
          created_at?: string
          description?: string | null
          event_date?: string | null
          id?: string
          sort_order?: number
          studio_id: string
          title: string
          updated_at?: string
        }
        Update: {
          cover_url?: string | null
          created_at?: string
          description?: string | null
          event_date?: string | null
          id?: string
          sort_order?: number
          studio_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "studio_portfolio_albums_studio_id_fkey"
            columns: ["studio_id"]
            isOneToOne: false
            referencedRelation: "studios"
            referencedColumns: ["id"]
          },
        ]
      }
      studio_portfolio_images: {
        Row: {
          album_id: string
          created_at: string
          id: string
          image_url: string
          media_type: string
          metadata: Json
          sort_order: number
          studio_id: string
        }
        Insert: {
          album_id: string
          created_at?: string
          id?: string
          image_url: string
          media_type?: string
          metadata?: Json
          sort_order?: number
          studio_id: string
        }
        Update: {
          album_id?: string
          created_at?: string
          id?: string
          image_url?: string
          media_type?: string
          metadata?: Json
          sort_order?: number
          studio_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "studio_portfolio_images_album_id_fkey"
            columns: ["album_id"]
            isOneToOne: false
            referencedRelation: "studio_portfolio_albums"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "studio_portfolio_images_studio_id_fkey"
            columns: ["studio_id"]
            isOneToOne: false
            referencedRelation: "studios"
            referencedColumns: ["id"]
          },
        ]
      }
      studio_r2_credentials: {
        Row: {
          access_key_id: string
          account_id: string
          bucket: string
          created_at: string
          last_test_message: string | null
          last_test_ok: boolean | null
          last_tested_at: string | null
          public_base_url: string | null
          region: string
          secret_access_key_encrypted: string
          studio_id: string
          updated_at: string
        }
        Insert: {
          access_key_id: string
          account_id: string
          bucket: string
          created_at?: string
          last_test_message?: string | null
          last_test_ok?: boolean | null
          last_tested_at?: string | null
          public_base_url?: string | null
          region?: string
          secret_access_key_encrypted: string
          studio_id: string
          updated_at?: string
        }
        Update: {
          access_key_id?: string
          account_id?: string
          bucket?: string
          created_at?: string
          last_test_message?: string | null
          last_test_ok?: boolean | null
          last_tested_at?: string | null
          public_base_url?: string | null
          region?: string
          secret_access_key_encrypted?: string
          studio_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "studio_r2_credentials_studio_id_fkey"
            columns: ["studio_id"]
            isOneToOne: true
            referencedRelation: "studios"
            referencedColumns: ["id"]
          },
        ]
      }
      studios: {
        Row: {
          brand_color: string
          created_at: string
          default_pricing: Json
          id: string
          logo_url: string | null
          name: string
          owner_id: string
          tagline: string | null
          updated_at: string
        }
        Insert: {
          brand_color?: string
          created_at?: string
          default_pricing?: Json
          id?: string
          logo_url?: string | null
          name: string
          owner_id: string
          tagline?: string | null
          updated_at?: string
        }
        Update: {
          brand_color?: string
          created_at?: string
          default_pricing?: Json
          id?: string
          logo_url?: string | null
          name?: string
          owner_id?: string
          tagline?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      contest_status_for_event: { Args: { _event_id: string }; Returns: Json }
      decrypt_r2_secret: {
        Args: { _key: string; _studio_id: string }
        Returns: {
          access_key_id: string
          account_id: string
          bucket: string
          public_base_url: string
          region: string
          secret_access_key: string
        }[]
      }
      event_analytics: { Args: { _event_id: string }; Returns: Json }
      finalize_contest_winner: { Args: { _event_id: string }; Returns: Json }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_studio_owner: { Args: { _studio_id: string }; Returns: boolean }
      leaderboard_for_event: {
        Args: { _event_id: string; _scope?: string }
        Returns: {
          display_name: string
          first_like_at: string
          guest_session_id: string
          like_count: number
          participant_id: string
          rank: number
        }[]
      }
      mark_prize_paid: { Args: { _event_id: string }; Returns: undefined }
      match_event_faces: {
        Args: { _descriptor: string; _event_id: string; _threshold?: number }
        Returns: {
          photo_id: string
          similarity: number
        }[]
      }
      match_event_faces_multi: {
        Args: { _descriptors: string[]; _event_id: string; _threshold?: number }
        Returns: {
          photo_id: string
          similarity: number
        }[]
      }
      match_event_photos_by_face_ids: {
        Args: {
          _event_id: string
          _face_ids: string[]
          _similarities: number[]
        }
        Returns: {
          photo_id: string
          similarity: number
        }[]
      }
      release_lock: { Args: { key: number }; Returns: boolean }
      studio_overview: { Args: { _studio_id: string }; Returns: Json }
      try_lock: { Args: { key: number }; Returns: boolean }
      upsert_r2_credentials: {
        Args: {
          _access_key_id: string
          _account_id: string
          _bucket: string
          _key: string
          _public_base_url: string
          _region: string
          _secret_access_key: string
          _studio_id: string
        }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "owner" | "admin"
      event_status: "upcoming" | "live" | "processing" | "completed"
      monetization_mode: "pay_per_image" | "social_contest" | "free"
      purchase_plan: "single" | "bundle" | "all"
      purchase_status: "pending" | "paid" | "failed"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["owner", "admin"],
      event_status: ["upcoming", "live", "processing", "completed"],
      monetization_mode: ["pay_per_image", "social_contest", "free"],
      purchase_plan: ["single", "bundle", "all"],
      purchase_status: ["pending", "paid", "failed"],
    },
  },
} as const
