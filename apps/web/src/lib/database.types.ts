
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "audit_log": {
                  Row: {
                    "action": string,"actor_id": string,"actor_role": Database["public"]['Enums']["app_role"],"created_at": string,"id": number,"new_value": Json | null,"old_value": Json | null,"row_id": string,"table_name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id": string,"actor_role": Database["public"]['Enums']["app_role"],"created_at"?: string,"id"?: never,"new_value"?: Json | null,"old_value"?: Json | null,"row_id": string,"table_name": string
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string,"actor_role"?: Database["public"]['Enums']["app_role"],"created_at"?: string,"id"?: never,"new_value"?: Json | null,"old_value"?: Json | null,"row_id"?: string,"table_name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"bye_requests": {
                  Row: {
                    "created_at": string,"event_id": string,"round": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"event_id": string,"round": number,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"event_id"?: string,"round"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bye_requests_belong_to_a_checkin"
      columns: ["event_id","user_id"]
isOneToOne: false
      referencedRelation: "event_checkins"
      referencedColumns: ["event_id","user_id"]
    }
                  ]
                },"calendar_tokens": {
                  Row: {
                    "feed_rotated_at": string,"feed_token": string,"link_token": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "feed_rotated_at"?: string,"feed_token"?: string,"link_token"?: string,"user_id": string
                  }
                  Update: {
                    "feed_rotated_at"?: string,"feed_token"?: string,"link_token"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "calendar_tokens_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"club_note_dismissals": {
                  Row: {
                    "note_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "note_id": string,"user_id": string
                  }
                  Update: {
                    "note_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "club_note_dismissals_note_id_fkey"
      columns: ["note_id"]
isOneToOne: false
      referencedRelation: "club_notes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "club_note_dismissals_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"club_notes": {
                  Row: {
                    "body": string,"created_at": string,"created_by": string | null,"id": string,"taken_down_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"taken_down_at"?: string | null
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"taken_down_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"club_settings": {
                  Row: {
                    "contact_email": string,"first_checkin_gate": boolean,"functions_url": string | null,"name": string,"only_row": boolean,"reminder_hours": number | null,"sender_email": string,"site_url": string,"time_zone": string,"time_zone_name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "contact_email"?: string,"first_checkin_gate"?: boolean,"functions_url"?: string | null,"name"?: string,"only_row"?: boolean,"reminder_hours"?: number | null,"sender_email"?: string,"site_url"?: string,"time_zone"?: string,"time_zone_name"?: string
                  }
                  Update: {
                    "contact_email"?: string,"first_checkin_gate"?: boolean,"functions_url"?: string | null,"name"?: string,"only_row"?: boolean,"reminder_hours"?: number | null,"sender_email"?: string,"site_url"?: string,"time_zone"?: string,"time_zone_name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"email_outbox": {
                  Row: {
                    "attempts": number,"created_at": string,"error": string | null,"event_id": string | null,"failed_at": string | null,"id": number,"kind": Database["public"]['Enums']["calendar_email_kind"],"next_attempt_at": string,"payload": NonNullable<Json>,"season_id": string | null,"sent_at": string | null,"skipped_at": string | null,"user_id": string,"email_is_queued": boolean | null
                  }
                  ComputedFields: "email_is_queued"
                  Insert: {
                    "attempts"?: number,"created_at"?: string,"error"?: string | null,"event_id"?: string | null,"failed_at"?: string | null,"id"?: never,"kind": Database["public"]['Enums']["calendar_email_kind"],"next_attempt_at"?: string,"payload"?: NonNullable<Json>,"season_id"?: string | null,"sent_at"?: string | null,"skipped_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "attempts"?: number,"created_at"?: string,"error"?: string | null,"event_id"?: string | null,"failed_at"?: string | null,"id"?: never,"kind"?: Database["public"]['Enums']["calendar_email_kind"],"next_attempt_at"?: string,"payload"?: NonNullable<Json>,"season_id"?: string | null,"sent_at"?: string | null,"skipped_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "email_outbox_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "email_outbox_season_id_fkey"
      columns: ["season_id"]
isOneToOne: false
      referencedRelation: "seasons"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "email_outbox_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"event_checkins": {
                  Row: {
                    "checked_in_at": string,"event_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "checked_in_at"?: string,"event_id": string,"user_id": string
                  }
                  Update: {
                    "checked_in_at"?: string,"event_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_checkins_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_checkins_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"event_declines": {
                  Row: {
                    "event_id": string,"said_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "event_id": string,"said_at"?: string,"user_id": string
                  }
                  Update: {
                    "event_id"?: string,"said_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_declines_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_declines_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"event_results": {
                  Row: {
                    "byes": number,"draws": number,"event_id": string,"forfeit_losses": number,"forfeit_wins": number,"game_points": number,"games_played": number,"losses": number,"place": number | null,"season_points": number,"section": number | null,"updated_at": string,"user_id": string,"wins": number
                  }
                  ComputedFields: never
                  Insert: {
                    "byes"?: number,"draws"?: number,"event_id": string,"forfeit_losses"?: number,"forfeit_wins"?: number,"game_points"?: number,"games_played"?: number,"losses"?: number,"place"?: number | null,"season_points"?: number,"section"?: number | null,"updated_at"?: string,"user_id": string,"wins"?: number
                  }
                  Update: {
                    "byes"?: number,"draws"?: number,"event_id"?: string,"forfeit_losses"?: number,"forfeit_wins"?: number,"game_points"?: number,"games_played"?: number,"losses"?: number,"place"?: number | null,"season_points"?: number,"section"?: number | null,"updated_at"?: string,"user_id"?: string,"wins"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_results_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_results_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"event_section_members": {
                  Row: {
                    "created_at": string,"event_id": string,"seat": number | null,"section_id": string,"user_id": string,"won_armageddon": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"event_id": string,"seat"?: number | null,"section_id": string,"user_id": string,"won_armageddon"?: boolean
                  }
                  Update: {
                    "created_at"?: string,"event_id"?: string,"seat"?: number | null,"section_id"?: string,"user_id"?: string,"won_armageddon"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_section_members_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_section_members_section_id_event_id_fkey"
      columns: ["section_id","event_id"]
isOneToOne: false
      referencedRelation: "event_sections"
      referencedColumns: ["id","event_id"]
    },{
      foreignKeyName: "event_section_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"event_sections": {
                  Row: {
                    "created_at": string,"event_id": string,"id": string,"label": string | null,"number": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"event_id": string,"id"?: string,"label"?: string | null,"number": number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"event_id"?: string,"id"?: string,"label"?: string | null,"number"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_sections_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    }
                  ]
                },"event_signups": {
                  Row: {
                    "created_at": string,"event_id": string,"moved_in_at": string | null,"place": Database["public"]['Enums']["signup_place"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"event_id": string,"moved_in_at"?: string | null,"place"?: Database["public"]['Enums']["signup_place"],"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"event_id"?: string,"moved_in_at"?: string | null,"place"?: Database["public"]['Enums']["signup_place"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_signups_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_signups_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"events": {
                  Row: {
                    "address": string | null,"auto_rounds": boolean,"boards": number | null,"calendar_sequence": number,"checkin_closes_at": string,"checkin_opens_at": string,"created_at": string,"created_by": string | null,"format": Database["public"]['Enums']["event_format"],"held_sections": (number)[],"id": string,"league_id": string | null,"location": string | null,"name": string,"next_round_held": boolean,"result_confirm_window": string,"season_id": string | null,"settings": NonNullable<Json>,"spaces": number | null,"spaces_grace_minutes": number,"starts_at": string,"status": Database["public"]['Enums']["event_status"],"time_control_increment": number,"time_control_minutes": number,"updated_at": string,"coming_count": number | null,"here_count": number | null,"played_count": number | null
                  }
                  ComputedFields: "coming_count" | "here_count" | "played_count"
                  Insert: {
                    "address"?: string | null,"auto_rounds"?: boolean,"boards"?: number | null,"calendar_sequence"?: number,"checkin_closes_at": string,"checkin_opens_at": string,"created_at"?: string,"created_by"?: string | null,"format": Database["public"]['Enums']["event_format"],"held_sections"?: (number)[],"id"?: string,"league_id"?: string | null,"location"?: string | null,"name": string,"next_round_held"?: boolean,"result_confirm_window"?: string,"season_id"?: string | null,"settings"?: NonNullable<Json>,"spaces"?: number | null,"spaces_grace_minutes"?: number,"starts_at": string,"status"?: Database["public"]['Enums']["event_status"],"time_control_increment"?: number,"time_control_minutes"?: number,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"auto_rounds"?: boolean,"boards"?: number | null,"calendar_sequence"?: number,"checkin_closes_at"?: string,"checkin_opens_at"?: string,"created_at"?: string,"created_by"?: string | null,"format"?: Database["public"]['Enums']["event_format"],"held_sections"?: (number)[],"id"?: string,"league_id"?: string | null,"location"?: string | null,"name"?: string,"next_round_held"?: boolean,"result_confirm_window"?: string,"season_id"?: string | null,"settings"?: NonNullable<Json>,"spaces"?: number | null,"spaces_grace_minutes"?: number,"starts_at"?: string,"status"?: Database["public"]['Enums']["event_status"],"time_control_increment"?: number,"time_control_minutes"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "events_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "leagues"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_season_id_fkey"
      columns: ["season_id"]
isOneToOne: false
      referencedRelation: "seasons"
      referencedColumns: ["id"]
    }
                  ]
                },"first_checkins": {
                  Row: {
                    "first_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "first_at"?: string,"user_id": string
                  }
                  Update: {
                    "first_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "first_checkins_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"games": {
                  Row: {
                    "black_id": string | null,"board": number,"created_at": string,"finalized_at": string | null,"finalized_by": string | null,"id": string,"kind": Database["public"]['Enums']["game_kind"],"rated": boolean,"result": Database["public"]['Enums']["game_result"] | null,"result_status": Database["public"]['Enums']["result_status"],"result_submitted_at": string | null,"round_id": string,"section_id": string | null,"updated_at": string,"white_id": string,"apply_game_rating": undefined | null,"count_final_game": undefined | null,"game_applies_in_order": boolean | null,"game_counts_for_ratings": boolean | null
                  }
                  ComputedFields: "apply_game_rating" | "count_final_game" | "game_applies_in_order" | "game_counts_for_ratings"
                  Insert: {
                    "black_id"?: string | null,"board": number,"created_at"?: string,"finalized_at"?: string | null,"finalized_by"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["game_kind"],"rated"?: never,"result"?: Database["public"]['Enums']["game_result"] | null,"result_status"?: Database["public"]['Enums']["result_status"],"result_submitted_at"?: string | null,"round_id": string,"section_id"?: string | null,"updated_at"?: string,"white_id": string
                  }
                  Update: {
                    "black_id"?: string | null,"board"?: number,"created_at"?: string,"finalized_at"?: string | null,"finalized_by"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["game_kind"],"rated"?: never,"result"?: Database["public"]['Enums']["game_result"] | null,"result_status"?: Database["public"]['Enums']["result_status"],"result_submitted_at"?: string | null,"round_id"?: string,"section_id"?: string | null,"updated_at"?: string,"white_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "games_black_id_fkey"
      columns: ["black_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "games_round_id_fkey"
      columns: ["round_id"]
isOneToOne: false
      referencedRelation: "rounds"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "games_section_id_fkey"
      columns: ["section_id"]
isOneToOne: false
      referencedRelation: "event_sections"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "games_white_id_fkey"
      columns: ["white_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"how_they_heard": {
                  Row: {
                    "answered_at": string,"source": Database["public"]['Enums']["heard_source"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answered_at"?: string,"source": Database["public"]['Enums']["heard_source"],"user_id": string
                  }
                  Update: {
                    "answered_at"?: string,"source"?: Database["public"]['Enums']["heard_source"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "how_they_heard_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ladder_positions": {
                  Row: {
                    "as_of_event_id": string | null,"missed_weeks": number,"quad": number,"rank": number | null,"season_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "as_of_event_id"?: string | null,"missed_weeks"?: number,"quad": number,"rank"?: number | null,"season_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "as_of_event_id"?: string | null,"missed_weeks"?: number,"quad"?: number,"rank"?: number | null,"season_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ladder_positions_as_of_event_id_fkey"
      columns: ["as_of_event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ladder_positions_season_id_fkey"
      columns: ["season_id"]
isOneToOne: false
      referencedRelation: "seasons"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ladder_positions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"league_organizers": {
                  Row: {
                    "added_at": string,"added_by": string | null,"league_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_at"?: string,"added_by"?: string | null,"league_id": string,"user_id": string
                  }
                  Update: {
                    "added_at"?: string,"added_by"?: string | null,"league_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "league_organizers_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "league_organizers_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "leagues"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "league_organizers_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"leagues": {
                  Row: {
                    "created_at": string,"created_by": string | null,"description": string | null,"id": string,"name": string,"place": string | null,"slug": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"name": string,"place"?: string | null,"slug"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"name"?: string,"place"?: string | null,"slug"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "leagues_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"night_feedback": {
                  Row: {
                    "choice": Database["public"]['Enums']["night_feedback_choice"],"comment": string | null,"event_id": string,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "choice": Database["public"]['Enums']["night_feedback_choice"],"comment"?: string | null,"event_id": string,"id"?: string
                  }
                  Update: {
                    "choice"?: Database["public"]['Enums']["night_feedback_choice"],"comment"?: string | null,"event_id"?: string,"id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "night_feedback_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    }
                  ]
                },"night_feedback_done": {
                  Row: {
                    "event_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "event_id": string,"user_id": string
                  }
                  Update: {
                    "event_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "night_feedback_done_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "night_feedback_done_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"no_show_claims": {
                  Row: {
                    "absent_user_id": string,"claimed_by": string,"created_at": string,"game_id": string,"id": string,"note": string | null,"resolved_at": string | null,"resolved_by": string | null,"status": Database["public"]['Enums']["claim_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "absent_user_id": string,"claimed_by": string,"created_at"?: string,"game_id": string,"id"?: string,"note"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"status"?: Database["public"]['Enums']["claim_status"],"updated_at"?: string
                  }
                  Update: {
                    "absent_user_id"?: string,"claimed_by"?: string,"created_at"?: string,"game_id"?: string,"id"?: string,"note"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"status"?: Database["public"]['Enums']["claim_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "no_show_claims_absent_user_id_fkey"
      columns: ["absent_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "no_show_claims_claimed_by_fkey"
      columns: ["claimed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "no_show_claims_game_id_fkey"
      columns: ["game_id"]
isOneToOne: false
      referencedRelation: "games"
      referencedColumns: ["id"]
    }
                  ]
                },"player_bans": {
                  Row: {
                    "banned_by": string | null,"ends_at": string | null,"id": string,"lifted_at": string | null,"lifted_by": string | null,"player_id": string,"reason": string,"rule": string | null,"starts_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "banned_by"?: string | null,"ends_at"?: string | null,"id"?: string,"lifted_at"?: string | null,"lifted_by"?: string | null,"player_id": string,"reason": string,"rule"?: string | null,"starts_at"?: string
                  }
                  Update: {
                    "banned_by"?: string | null,"ends_at"?: string | null,"id"?: string,"lifted_at"?: string | null,"lifted_by"?: string | null,"player_id"?: string,"reason"?: string,"rule"?: string | null,"starts_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "player_bans_banned_by_fkey"
      columns: ["banned_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "player_bans_lifted_by_fkey"
      columns: ["lifted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "player_bans_player_id_fkey"
      columns: ["player_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"player_concerns": {
                  Row: {
                    "id": string,"note": string,"player_id": string,"raised_at": string,"raised_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"note": string,"player_id": string,"raised_at"?: string,"raised_by"?: string | null
                  }
                  Update: {
                    "id"?: string,"note"?: string,"player_id"?: string,"raised_at"?: string,"raised_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "player_concerns_player_id_fkey"
      columns: ["player_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "player_concerns_raised_by_fkey"
      columns: ["raised_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "calendar_emails": boolean,"confirmed_at": string | null,"created_at": string,"display_name": string,"end_of_night_card": boolean,"external_rating": number | null,"external_rating_source": Database["public"]['Enums']["rating_source"] | null,"id": string,"outside_rating_given": boolean | null,"rating_hidden": boolean,"removed_at": string | null,"terms_agreed_at": string | null,"terms_version": number | null,"updated_at": string,"rules_initial_deviation": number | null,"rules_initial_rating": number | null
                  }
                  ComputedFields: "rules_initial_deviation" | "rules_initial_rating"
                  Insert: {
                    "calendar_emails"?: boolean,"confirmed_at"?: string | null,"created_at"?: string,"display_name": string,"end_of_night_card"?: boolean,"external_rating"?: number | null,"external_rating_source"?: Database["public"]['Enums']["rating_source"] | null,"id": string,"outside_rating_given"?: never,"rating_hidden"?: boolean,"removed_at"?: string | null,"terms_agreed_at"?: string | null,"terms_version"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "calendar_emails"?: boolean,"confirmed_at"?: string | null,"created_at"?: string,"display_name"?: string,"end_of_night_card"?: boolean,"external_rating"?: number | null,"external_rating_source"?: Database["public"]['Enums']["rating_source"] | null,"id"?: string,"outside_rating_given"?: never,"rating_hidden"?: boolean,"removed_at"?: string | null,"terms_agreed_at"?: string | null,"terms_version"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"rating_history": {
                  Row: {
                    "created_at": string,"deviation_after": number,"deviation_before": number,"game_id": string,"games_played_after": number,"id": number,"rating_after": number,"rating_before": number,"rating_exact_after": number,"user_id": string,"volatility_after": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deviation_after": number,"deviation_before": number,"game_id": string,"games_played_after": number,"id"?: never,"rating_after": number,"rating_before": number,"rating_exact_after": number,"user_id": string,"volatility_after": number
                  }
                  Update: {
                    "created_at"?: string,"deviation_after"?: number,"deviation_before"?: number,"game_id"?: string,"games_played_after"?: number,"id"?: never,"rating_after"?: number,"rating_before"?: number,"rating_exact_after"?: number,"user_id"?: string,"volatility_after"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "rating_history_game_id_fkey"
      columns: ["game_id"]
isOneToOne: false
      referencedRelation: "games"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rating_history_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ratings": {
                  Row: {
                    "deviation": number,"established_at": string | null,"games_played": number,"initial_deviation": number,"initial_rating": number,"last_rated_at": string | null,"rating": number,"rating_exact": number,"updated_at": string,"user_id": string,"volatility": number
                  }
                  ComputedFields: never
                  Insert: {
                    "deviation": number,"established_at"?: string | null,"games_played"?: number,"initial_deviation": number,"initial_rating": number,"last_rated_at"?: string | null,"rating": number,"rating_exact": number,"updated_at"?: string,"user_id": string,"volatility"?: number
                  }
                  Update: {
                    "deviation"?: number,"established_at"?: string | null,"games_played"?: number,"initial_deviation"?: number,"initial_rating"?: number,"last_rated_at"?: string | null,"rating"?: number,"rating_exact"?: number,"updated_at"?: string,"user_id"?: string,"volatility"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "ratings_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"result_confirmations": {
                  Row: {
                    "confirmed_by": string,"created_at": string,"game_id": string,"id": string,"superseded_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "confirmed_by": string,"created_at"?: string,"game_id": string,"id"?: string,"superseded_at"?: string | null
                  }
                  Update: {
                    "confirmed_by"?: string,"created_at"?: string,"game_id"?: string,"id"?: string,"superseded_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "result_confirmations_confirmed_by_fkey"
      columns: ["confirmed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "result_confirmations_game_id_fkey"
      columns: ["game_id"]
isOneToOne: false
      referencedRelation: "games"
      referencedColumns: ["id"]
    }
                  ]
                },"result_flags": {
                  Row: {
                    "created_at": string,"flagged_by": string,"game_id": string,"id": string,"reason": string,"superseded_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"flagged_by": string,"game_id": string,"id"?: string,"reason": string,"superseded_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"flagged_by"?: string,"game_id"?: string,"id"?: string,"reason"?: string,"superseded_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "result_flags_flagged_by_fkey"
      columns: ["flagged_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "result_flags_game_id_fkey"
      columns: ["game_id"]
isOneToOne: false
      referencedRelation: "games"
      referencedColumns: ["id"]
    }
                  ]
                },"result_submissions": {
                  Row: {
                    "created_at": string,"game_id": string,"id": string,"result": Database["public"]['Enums']["game_result"],"submitted_by": string,"superseded_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"game_id": string,"id"?: string,"result": Database["public"]['Enums']["game_result"],"submitted_by": string,"superseded_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"game_id"?: string,"id"?: string,"result"?: Database["public"]['Enums']["game_result"],"submitted_by"?: string,"superseded_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "result_submissions_game_id_fkey"
      columns: ["game_id"]
isOneToOne: false
      referencedRelation: "games"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "result_submissions_submitted_by_fkey"
      columns: ["submitted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"roles": {
                  Row: {
                    "created_at": string,"granted_by": string | null,"role": Database["public"]['Enums']["app_role"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"granted_by"?: string | null,"role"?: Database["public"]['Enums']["app_role"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"granted_by"?: string | null,"role"?: Database["public"]['Enums']["app_role"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"rounds": {
                  Row: {
                    "completed_at": string | null,"created_at": string,"event_id": string,"id": string,"number": number,"pairing": Database["public"]['Enums']["round_pairing"],"section_id": string | null,"started_at": string | null,"status": Database["public"]['Enums']["round_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_at"?: string | null,"created_at"?: string,"event_id": string,"id"?: string,"number": number,"pairing"?: Database["public"]['Enums']["round_pairing"],"section_id"?: string | null,"started_at"?: string | null,"status"?: Database["public"]['Enums']["round_status"],"updated_at"?: string
                  }
                  Update: {
                    "completed_at"?: string | null,"created_at"?: string,"event_id"?: string,"id"?: string,"number"?: number,"pairing"?: Database["public"]['Enums']["round_pairing"],"section_id"?: string | null,"started_at"?: string | null,"status"?: Database["public"]['Enums']["round_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rounds_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rounds_section_is_the_nights"
      columns: ["section_id","event_id"]
isOneToOne: false
      referencedRelation: "event_sections"
      referencedColumns: ["id","event_id"]
    }
                  ]
                },"season_awards": {
                  Row: {
                    "award": string,"awarded_at": string,"id": number,"rating_from": number | null,"rating_to": number | null,"rival_id": string | null,"season_id": string,"tally": number,"user_id": string,"wins": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "award": string,"awarded_at"?: string,"id"?: never,"rating_from"?: number | null,"rating_to"?: number | null,"rival_id"?: string | null,"season_id": string,"tally": number,"user_id": string,"wins"?: number | null
                  }
                  Update: {
                    "award"?: string,"awarded_at"?: string,"id"?: never,"rating_from"?: number | null,"rating_to"?: number | null,"rival_id"?: string | null,"season_id"?: string,"tally"?: number,"user_id"?: string,"wins"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "season_awards_rival_id_fkey"
      columns: ["rival_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "season_awards_season_id_fkey"
      columns: ["season_id"]
isOneToOne: false
      referencedRelation: "seasons"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "season_awards_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"season_signups": {
                  Row: {
                    "created_at": string,"season_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"season_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"season_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "season_signups_season_id_fkey"
      columns: ["season_id"]
isOneToOne: false
      referencedRelation: "seasons"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "season_signups_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"season_standings": {
                  Row: {
                    "byes": number,"draws": number,"forfeit_losses": number,"forfeit_wins": number,"losses": number,"nights_played": number,"points": number,"quad_wins": number,"season_id": string,"updated_at": string,"user_id": string,"wins": number
                  }
                  ComputedFields: never
                  Insert: {
                    "byes"?: number,"draws"?: number,"forfeit_losses"?: number,"forfeit_wins"?: number,"losses"?: number,"nights_played"?: number,"points"?: number,"quad_wins"?: number,"season_id": string,"updated_at"?: string,"user_id": string,"wins"?: number
                  }
                  Update: {
                    "byes"?: number,"draws"?: number,"forfeit_losses"?: number,"forfeit_wins"?: number,"losses"?: number,"nights_played"?: number,"points"?: number,"quad_wins"?: number,"season_id"?: string,"updated_at"?: string,"user_id"?: string,"wins"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "season_standings_season_id_fkey"
      columns: ["season_id"]
isOneToOne: false
      referencedRelation: "seasons"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "season_standings_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"season_trophies": {
                  Row: {
                    "awarded_at": string,"awarded_by": string | null,"nights_played": number,"place": number,"points": number,"season_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "awarded_at"?: string,"awarded_by"?: string | null,"nights_played": number,"place": number,"points": number,"season_id": string,"user_id": string
                  }
                  Update: {
                    "awarded_at"?: string,"awarded_by"?: string | null,"nights_played"?: number,"place"?: number,"points"?: number,"season_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "season_trophies_awarded_by_fkey"
      columns: ["awarded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "season_trophies_season_id_fkey"
      columns: ["season_id"]
isOneToOne: false
      referencedRelation: "seasons"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "season_trophies_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"seasons": {
                  Row: {
                    "created_at": string,"ends_on": string,"format": Database["public"]['Enums']["event_format"],"id": string,"league_id": string,"name": string,"scoring_rule": string,"starts_on": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"ends_on": string,"format"?: Database["public"]['Enums']["event_format"],"id"?: string,"league_id"?: string,"name": string,"scoring_rule"?: string,"starts_on": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"ends_on"?: string,"format"?: Database["public"]['Enums']["event_format"],"id"?: string,"league_id"?: string,"name"?: string,"scoring_rule"?: string,"starts_on"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "seasons_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "leagues"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "add_night_feedback_line":
{ Args: { "p_answer": string,"p_line": string }; Returns: undefined
                           },
"answer_night_feedback":
{ Args: { "p_choice": Database["public"]['Enums']["night_feedback_choice"],"p_event": string }; Returns: string
                           },
"apply_game_rating":
{ Args: { "g": Omit<Database["public"]['Tables']["games"]['Row'], Database["public"]['Tables']["games"]['ComputedFields']> }; Returns: undefined
                           },
"attendance_lock":
{ Args: { "p_event": string,"p_user": string }; Returns: undefined
                           },
"audit_row_is_mine":
{ Args: { "p_new": Json,"p_old": Json,"p_row_id": string,"p_table": string }; Returns: boolean
                           },
"award_season":
{ Args: { "p_season": string }; Returns: undefined
                           },
"ban_in_force":
{ Args: { "p_player": string }; Returns: boolean
                           },
"ban_player_as":
{ Args: { "p_actor": string,"p_ends_at": string,"p_player": string,"p_reason": string,"p_rule": string }; Returns: Json
                           },
"banned_among":
{ Args: { "p_players": (string)[] }; Returns: string[]
                           },
"bans_in_force":
{ Args: { "p_players": (string)[] }; Returns: string[]
                           },
"calendar_email_limits":
{ Args: Record<PropertyKey, never>; Returns: {
              "per_day": number,"per_run": number
            }[]
                           },
"calendar_emails_due":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"calendar_feed":
{ Args: { "p_token": string }; Returns: Json
                           },
"calendar_night":
{ Args: { "p_event": string,"p_user": string }; Returns: Json
                           },
"calendar_night_for_token":
{ Args: { "p_event": string,"p_token": string }; Returns: Json
                           },
"came_back_first_timers":
{ Args: { "p_before"?: string,"p_from"?: string,"p_season"?: string }; Returns: {
              "back_event_id": string,"back_starts_at": string,"came_back": boolean,"display_name": string,"event_id": string,"former": boolean,"heard": Database["public"]['Enums']["heard_source"],"known_by": string,"player_id": string,"starts_at": string
            }[]
                           },
"came_back_nights":
{ Args: { "p_before"?: string,"p_from"?: string,"p_season"?: string }; Returns: {
              "at_round_one": number,"came": number,"came_back": number,"event_id": string,"heard_friend": number,"heard_instagram": number,"heard_other": number,"heard_reddit": number,"heard_walked_by": number,"known_by": string,"name": string,"new_players": number,"not_back": number,"not_known": number,"season_id": string,"season_name": string,"starts_at": string,"status": Database["public"]['Enums']["event_status"]
            }[]
                           },
"casual_no_show_window":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"casual_room_me":
{ Args: { "p_event": string }; Returns: Json
                           },
"casual_room_state":
{ Args: { "p_event": string,"p_key": string }; Returns: Json
                           },
"casual_room_write":
{ Args: { "p_event": string,"p_games": Json,"p_key": string }; Returns: Json
                           },
"check_in_as":
{ Args: { "p_actor": string,"p_event": string,"p_player": string }; Returns: Json
                           },
"check_out_as":
{ Args: { "p_actor": string,"p_event": string,"p_player": string }; Returns: Json
                           },
"checkin_window_open":
{ Args: { "p_event": string }; Returns: boolean
                           },
"claim_calendar_emails":
{ Args: { "p_limit": number }; Returns: Json[]
                           },
"close_casual_night":
{ Args: { "p_event": string }; Returns: Json
                           },
"close_casual_night_as":
{ Args: { "p_actor": string,"p_event": string }; Returns: Json
                           },
"close_ladder_night":
{ Args: { "p_actor": string,"p_event": string,"p_expected": Json,"p_ladder": Json,"p_ladder_seen": Json,"p_picks": Json,"p_results": Json }; Returns: Json
                           },
"close_night":
{ Args: { "p_actor": string,"p_event": string,"p_expected": Json,"p_results": Json }; Returns: Json
                           },
"club_day":
{ Args: { "p_at": string }; Returns: string
                           },
"club_identity":
{ Args: Record<PropertyKey, never>; Returns: {
              "contact_email": string,"name": string,"site_url": string,"time_zone": string,"time_zone_name": string
            }[]
                           },
"club_time_zone":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"coming_count":
{ Args: { "night": Omit<Database["public"]['Tables']["events"]['Row'], Database["public"]['Tables']["events"]['ComputedFields']> }; Returns: number
                           },
"count_final_game":
{ Args: { "p_game": Omit<Database["public"]['Tables']["games"]['Row'], Database["public"]['Tables']["games"]['ComputedFields']> }; Returns: undefined
                           },
"create_night_as":
{ Args: { "p_actor": string,"p_night": Json }; Returns: string
                           },
"day_in_words":
{ Args: { "p_day": string }; Returns: string
                           },
"delete_draft_as":
{ Args: { "p_actor": string,"p_event": string }; Returns: Json
                           },
"email_is_queued":
{ Args: { "o": Omit<Database["public"]['Tables']["email_outbox"]['Row'], Database["public"]['Tables']["email_outbox"]['ComputedFields']> }; Returns: boolean
                           },
"email_timer_key":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"email_timer_key_is":
{ Args: { "p_key": string }; Returns: boolean
                           },
"event_is_open":
{ Args: { "p_event": string }; Returns: boolean
                           },
"exact_rating":
{ Args: { "p_player": string }; Returns: {
              "deviation": number,"initial_deviation": number,"rating_exact": number,"volatility": number
            }[]
                           },
"exact_rating_history":
{ Args: { "p_player": string }; Returns: {
              "deviation_after": number,"deviation_before": number,"game_id": string,"id": number,"rating_exact_after": number,"volatility_after": number
            }[]
                           },
"fill_spaces":
{ Args: { "p_event": string }; Returns: number
                           },
"finalize_due_results":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"finalize_round_results":
{ Args: { "p_round": string }; Returns: number
                           },
"finish_calendar_email":
{ Args: { "p_error"?: string,"p_id": number,"p_retry"?: boolean }; Returns: undefined
                           },
"forget_old_bans_and_concerns":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"game_applies_in_order":
{ Args: { "p_game": Omit<Database["public"]['Tables']["games"]['Row'], Database["public"]['Tables']["games"]['ComputedFields']> }; Returns: boolean
                           },
"game_counts_for_ratings":
{ Args: { "p_game": Omit<Database["public"]['Tables']["games"]['Row'], Database["public"]['Tables']["games"]['ComputedFields']> }; Returns: boolean
                           },
"game_event_is_open":
{ Args: { "p_game": string }; Returns: boolean
                           },
"game_result_status":
{ Args: { "p_game": string }; Returns: Database["public"]['Enums']["result_status"]
                           },
"game_submitter":
{ Args: { "p_game": string }; Returns: string
                           },
"has_visible_text":
{ Args: { "p_text": string }; Returns: boolean
                           },
"here_count":
{ Args: { "night": Omit<Database["public"]['Tables']["events"]['Row'], Database["public"]['Tables']["events"]['ComputedFields']> }; Returns: number
                           },
"hold_next_round_as":
{ Args: { "p_actor": string,"p_event": string,"p_held": boolean,"p_section": number }; Returns: Json
                           },
"hold_section_round":
{ Args: { "p_event": string,"p_held": boolean,"p_section": number }; Returns: boolean
                           },
"hold_the_ladder":
{ Args: { "p_season": string,"p_seen": Json }; Returns: boolean
                           },
"holds_a_space_in_the_grace":
{ Args: { "p_event": string,"p_player": string }; Returns: boolean
                           },
"is_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_game_participant":
{ Args: { "p_game": string }; Returns: boolean
                           },
"is_organizer":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"keepalive":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"ladder_snapshot":
{ Args: { "p_season": string }; Returns: Json
                           },
"league_slug":
{ Args: { "p_name": string }; Returns: string
                           },
"lift_ban_as":
{ Args: { "p_actor": string,"p_ban": string }; Returns: Json
                           },
"meetup_room_key_is":
{ Args: { "p_key": string }; Returns: boolean
                           },
"move_up":
{ Args: { "p_event": string,"p_player": string }; Returns: {
              "moved": boolean,"over_the_limit": boolean,"waiting_ahead": number
            }[]
                           },
"move_up_as":
{ Args: { "p_actor": string,"p_event": string,"p_player": string }; Returns: Json
                           },
"my_ban":
{ Args: Record<PropertyKey, never>; Returns: {
              "ends_at": string,"starts_at": string
            }[]
                           },
"my_game_history":
{ Args: { "p_before"?: string,"p_from"?: string,"p_limit"?: number,"p_offset"?: number,"p_season"?: string }; Returns: {
              "colour": string,"event_id": string,"event_name": string,"game_id": string,"kind": Database["public"]['Enums']["game_kind"],"opponent_id": string,"opponent_name": string,"rating_after": number,"rating_before": number,"result": Database["public"]['Enums']["game_result"],"round": number,"season_id": string,"season_name": string,"starts_at": string,"total": number
            }[]
                           },
"my_terms_agreement":
{ Args: Record<PropertyKey, never>; Returns: {
              "agreed_at": string,"version": number
            }[]
                           },
"name_key":
{ Args: { "p_name": string }; Returns: string
                           },
"new_calendar_token":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"newly_ready":
{ Args: { "p_after": Json,"p_before": Json }; Returns: Json
                           },
"next_round_ready":
{ Args: { "p_event": string }; Returns: boolean
                           },
"night_columns_in":
{ Args: { "p_fields": Json }; Returns: string
                           },
"night_counts":
{ Args: { "p_event": string }; Returns: {
              "coming": number,"here": number,"waiting": number
            }[]
                           },
"night_feedback_due":
{ Args: Record<PropertyKey, never>; Returns: {
              "event_id": string,"name": string,"starts_at": string
            }[]
                           },
"night_feedback_take_turn":
{ Args: { "p_event": string }; Returns: undefined
                           },
"night_form_columns":
{ Args: Record<PropertyKey, never>; Returns: (string)[]
                           },
"night_has_a_rated_result":
{ Args: { "p_event": string }; Returns: boolean
                           },
"night_matches":
{ Args: { "p_event": string,"p_expected": Json }; Returns: boolean
                           },
"night_of_changed_row":
{ Args: { "p_row": Json,"p_table": string }; Returns: string
                           },
"night_results":
{ Args: { "p_event": string }; Returns: Json
                           },
"night_section_of":
{ Args: { "p_event": string,"p_player": string }; Returns: number
                           },
"night_spaces":
{ Args: { "p_event": string }; Returns: {
              "released": boolean,"releases_at": string,"spaces": number,"taken": number,"waiting": number,"waitlist": (string)[]
            }[]
                           },
"night_unanswered":
{ Args: { "p_event": string }; Returns: number
                           },
"no_show_claim_wait":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"only_league":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"outside_rating":
{ Args: { "p_player": string }; Returns: {
              "rating": number,"source": Database["public"]['Enums']["rating_source"]
            }[]
                           },
"pair_and_close_casual_nights":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"pair_casual_night":
{ Args: { "p_event": string }; Returns: Json
                           },
"pair_casual_night_as":
{ Args: { "p_actor": string,"p_event": string }; Returns: Json
                           },
"played_count":
{ Args: { "night": Omit<Database["public"]['Tables']["events"]['Row'], Database["public"]['Tables']["events"]['ComputedFields']> }; Returns: number
                           },
"played_night":
{ Args: { "p_event": string }; Returns: boolean
                           },
"played_tonight":
{ Args: { "p_event": string,"p_player": string }; Returns: boolean
                           },
"player_game_history":
{ Args: { "p_before"?: string,"p_from"?: string,"p_limit"?: number,"p_offset"?: number,"p_player": string,"p_season"?: string }; Returns: {
              "colour": string,"event_id": string,"event_name": string,"game_id": string,"kind": Database["public"]['Enums']["game_kind"],"night_place": number,"night_points": number,"opponent_id": string,"opponent_name": string,"opponent_rating_before": number,"rating_after": number,"rating_before": number,"result": Database["public"]['Enums']["game_result"],"round": number,"season_id": string,"season_name": string,"starts_at": string,"total": number
            }[]
                           },
"post_club_note":
{ Args: { "p_body": string }; Returns: string
                           },
"raise_concern_as":
{ Args: { "p_actor": string,"p_note": string,"p_player": string }; Returns: Json
                           },
"rated_games_in_order":
{ Args: Record<PropertyKey, never>; Returns: {
              "black_id": string | null,
"board": number,
"created_at": string,
"finalized_at": string | null,
"finalized_by": string | null,
"id": string,
"kind": Database["public"]['Enums']["game_kind"],
"rated": boolean,
"result": Database["public"]['Enums']["game_result"] | null,
"result_status": Database["public"]['Enums']["result_status"],
"result_submitted_at": string | null,
"round_id": string,
"section_id": string | null,
"updated_at": string,
"white_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "games"
        isOneToOne: false
        isSetofReturn: true
      } },
"rating_is_hidden":
{ Args: { "p_player": string }; Returns: boolean
                           },
"rating_is_provisional":
{ Args: { "p_player": string }; Returns: boolean
                           },
"rebuild_season_standings":
{ Args: { "p_season": string }; Returns: undefined
                           },
"recompute_ratings":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"remind_of_meetups":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"remove_player":
{ Args: { "p_actor"?: string,"p_confirm_name": string,"p_player": string }; Returns: Json
                           },
"rename_player_as":
{ Args: { "p_actor": string,"p_name": string,"p_player": string }; Returns: Json
                           },
"renumber_the_ladder":
{ Args: { "p_season": string }; Returns: undefined
                           },
"replace_night_results":
{ Args: { "p_event": string,"p_results": Json }; Returns: undefined
                           },
"replay_ratings":
{ Args: { "p_board": number,"p_full": boolean,"p_game": string,"p_players": (string)[],"p_round": number,"p_starts": string }; Returns: number
                           },
"report_result_as":
{ Args: { "p_actor": string,"p_game": string,"p_result": Database["public"]['Enums']["game_result"] }; Returns: Json
                           },
"request_bye":
{ Args: { "p_event": string,"p_player"?: string,"p_round": number }; Returns: Json
                           },
"request_bye_as":
{ Args: { "p_actor": string,"p_event": string,"p_player": string,"p_round": number }; Returns: Json
                           },
"restore_report":
{ Args: { "p_game": string,"p_result": Database["public"]['Enums']["game_result"] }; Returns: boolean
                           },
"restore_report_as":
{ Args: { "p_actor": string,"p_game": string,"p_result": Database["public"]['Enums']["game_result"] }; Returns: Json
                           },
"rewrite_night_results":
{ Args: { "p_actor": string,"p_event": string,"p_expected": Json,"p_results": Json }; Returns: Json
                           },
"rotate_calendar_feed":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"round_ready_to_pair":
{ Args: { "p_game": string }; Returns: Json
                           },
"rounds_paired_for":
{ Args: { "p_event": string,"p_player": string }; Returns: number
                           },
"rules_glicko_f":
{ Args: { "p_a": number,"p_delta": number,"p_phi": number,"p_tau": number,"p_v": number,"p_x": number }; Returns: number
                           },
"rules_glicko_game":
{ Args: { "p_deviation": number,"p_opponent_deviation": number,"p_opponent_rating": number,"p_rating": number,"p_score": number,"p_volatility": number }; Returns: Record<string, unknown>
                           },
"rules_idle_periods":
{ Args: { "p_at": string,"p_last": string }; Returns: number
                           },
"rules_inflate_deviation":
{ Args: { "p_deviation": number,"p_periods": number,"p_volatility": number }; Returns: number
                           },
"rules_initial_deviation":
{ Args: { "p_profile": Omit<Database["public"]['Tables']["profiles"]['Row'], Database["public"]['Tables']["profiles"]['ComputedFields']> }; Returns: number
                           },
"rules_initial_rating":
{ Args: { "p_profile": Omit<Database["public"]['Tables']["profiles"]['Row'], Database["public"]['Tables']["profiles"]['ComputedFields']> }; Returns: number
                           },
"runs_game":
{ Args: { "p_game": string }; Returns: boolean
                           },
"runs_league":
{ Args: { "p_league": string }; Returns: boolean
                           },
"runs_night":
{ Args: { "p_event": string }; Returns: boolean
                           },
"save_league_as":
{ Args: { "p_actor": string,"p_description": string,"p_league": string,"p_name": string,"p_organizers": (string)[],"p_place": string }; Returns: Json
                           },
"save_season_as":
{ Args: { "p_actor": string,"p_ends_on": string,"p_format": Database["public"]['Enums']["event_format"],"p_league": string,"p_name": string,"p_season": string,"p_starts_on": string }; Returns: Json
                           },
"season_podium":
{ Args: { "p_season": string }; Returns: {
              "nights_played": number,"place": number,"points": number,"user_id": string
            }[]
                           },
"season_podium_of":
{ Args: { "p_season": string }; Returns: {
              "nights_played": number,"place": number,"points": number,"user_id": string
            }[]
                           },
"season_rated_games":
{ Args: { "p_season": string }; Returns: {
              "black_id": string,"game_id": string,"result": Database["public"]['Enums']["game_result"],"white_id": string
            }[]
                           },
"season_takes_signups":
{ Args: { "p_season": string }; Returns: boolean
                           },
"seat_late_arrivals":
{ Args: { "p_event": string }; Returns: number
                           },
"seat_quads":
{ Args: { "p_actor": string,"p_boards": Json,"p_checked_in": Json,"p_event": string,"p_ladder": Json,"p_ladder_seen": Json,"p_quads": Json }; Returns: Json
                           },
"section_round_ready":
{ Args: { "p_section": string }; Returns: boolean
                           },
"sees_members":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"set_organizer_as":
{ Args: { "p_actor": string,"p_organizer": boolean,"p_player": string }; Returns: Json
                           },
"set_result_as":
{ Args: { "p_actor": string,"p_game": string,"p_result"?: Database["public"]['Enums']["game_result"],"p_seen_result"?: Database["public"]['Enums']["game_result"],"p_seen_status": Database["public"]['Enums']["result_status"] }; Returns: Json
                           },
"settle_claim_as":
{ Args: { "p_actor": string,"p_claim": string,"p_upheld": boolean }; Returns: Json
                           },
"settle_dispute":
{ Args: { "p_game": string }; Returns: Json
                           },
"settle_dispute_as":
{ Args: { "p_actor": string,"p_game": string }; Returns: Json
                           },
"settle_night":
{ Args: { "p_actor": string,"p_event": string,"p_role": Database["public"]['Enums']["app_role"] }; Returns: undefined
                           },
"sign_up_as":
{ Args: { "p_actor": string,"p_event": string,"p_player": string }; Returns: Json
                           },
"sign_up_for_season_as":
{ Args: { "p_actor": string,"p_season": string }; Returns: Json
                           },
"signing_up_by_season":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"skip_night_feedback":
{ Args: { "p_event": string }; Returns: undefined
                           },
"spaces_release_at":
{ Args: { "p_grace_minutes": number,"p_starts_at": string }; Returns: string
                           },
"spaces_taken":
{ Args: { "p_event": string,"p_released": boolean }; Returns: number
                           },
"speak_for":
{ Args: { "p_actor": string }; Returns: string
                           },
"stop_speaking":
{ Args: { "p_was": string }; Returns: undefined
                           },
"swap_players":
{ Args: { "p_first": string,"p_first_game": string,"p_second": string,"p_second_game": string }; Returns: Json
                           },
"swap_players_as":
{ Args: { "p_actor": string,"p_first": string,"p_first_game": string,"p_second": string,"p_second_game": string }; Returns: Json
                           },
"take_down_club_note":
{ Args: { "p_note": string }; Returns: boolean
                           },
"terms_version":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"unpair_round":
{ Args: { "p_actor": string,"p_event": string,"p_number": number,"p_section"?: number }; Returns: Json
                           },
"unseat_quads":
{ Args: { "p_actor": string,"p_event": string }; Returns: Json
                           },
"unsubscribe_calendar_emails":
{ Args: { "p_token": string }; Returns: boolean
                           },
"upcoming_nights":
{ Args: Record<PropertyKey, never>; Returns: {
              "coming": number,"format": Database["public"]['Enums']["event_format"],"id": string,"location": string,"name": string,"rounds": number,"spaces": number,"spaces_left": number,"starts_at": string,"time_control_increment": number,"time_control_minutes": number
            }[]
                           },
"update_night_as":
{ Args: { "p_actor": string,"p_changes": Json,"p_event": string,"p_from": (Database["public"]['Enums']["event_status"])[] }; Returns: Json
                           },
"user_role":
{ Args: { "p_user": string }; Returns: Database["public"]['Enums']["app_role"]
                           },
"user_runs_league":
{ Args: { "p_league": string,"p_user": string }; Returns: boolean
                           },
"user_runs_night":
{ Args: { "p_event": string,"p_user": string }; Returns: boolean
                           },
"waits_once_spaces_are_released":
{ Args: { "p_event": string,"p_player": string }; Returns: boolean
                           },
"withdraw_bye":
{ Args: { "p_event": string,"p_player"?: string,"p_round": number }; Returns: Json
                           },
"withdraw_bye_as":
{ Args: { "p_actor": string,"p_event": string,"p_player": string,"p_round": number }; Returns: Json
                           },
"write_paired_round":
{ Args: { "p_actor": string,"p_boards": Json,"p_checked_in"?: Json,"p_event": string,"p_expected": Json,"p_number": number,"p_pairing"?: Database["public"]['Enums']["round_pairing"],"p_section"?: number }; Returns: Json
                           },
"write_season_awards":
{ Args: { "p_season": string }; Returns: undefined
                           }
          }
          Enums: {
            "app_role": "player"|"organizer"|"admin","calendar_email_kind": "signup"|"season"|"moved"|"moved_in"|"cancelled"|"reminder","claim_status": "pending"|"confirmed"|"rejected","event_format": "ladder"|"swiss"|"casual","event_status": "draft"|"open"|"closed"|"cancelled","game_kind": "regular"|"tiebreak"|"casual","game_result": "1-0"|"0-1"|"1/2-1/2"|"+/-"|"-/+"|"-/-","heard_source": "instagram"|"reddit"|"friend"|"walked_by"|"other","night_feedback_choice": "great"|"fine"|"not_great","rating_source": "uscf"|"chesscom_rapid"|"lichess_rapid"|"other","result_status": "pending"|"submitted"|"flagged"|"final","round_pairing": "swiss"|"round_robin"|"casual","round_status": "pending"|"in_progress"|"complete","signup_place": "in"|"waiting"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "app_role": ["player", "organizer", "admin"],"calendar_email_kind": ["signup", "season", "moved", "moved_in", "cancelled", "reminder"],"claim_status": ["pending", "confirmed", "rejected"],"event_format": ["ladder", "swiss", "casual"],"event_status": ["draft", "open", "closed", "cancelled"],"game_kind": ["regular", "tiebreak", "casual"],"game_result": ["1-0", "0-1", "1/2-1/2", "+/-", "-/+", "-/-"],"heard_source": ["instagram", "reddit", "friend", "walked_by", "other"],"night_feedback_choice": ["great", "fine", "not_great"],"rating_source": ["uscf", "chesscom_rapid", "lichess_rapid", "other"],"result_status": ["pending", "submitted", "flagged", "final"],"round_pairing": ["swiss", "round_robin", "casual"],"round_status": ["pending", "in_progress", "complete"],"signup_place": ["in", "waiting"]
          }
        }
} as const
