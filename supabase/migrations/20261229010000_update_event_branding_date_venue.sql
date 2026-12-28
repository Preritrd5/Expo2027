-- Update legacy default event branding, date, venue, and description in public.expo_settings
-- Safe and idempotent: updates only exact legacy default values without overwriting custom admin edits.

update public.expo_settings
set config = jsonb_set(
  jsonb_set(
    jsonb_set(
      jsonb_set(
        jsonb_set(
          jsonb_set(
            config,
            '{title}',
            case
              when config->>'title' is null or config->>'title' = 'Innovnexus'
                then to_jsonb('Project Expo 2027'::text)
              else config->'title'
            end
          ),
          '{tagline}',
          case
            when config->>'tagline' is null or config->>'tagline' = 'Annual Project Expo'
              then to_jsonb('Organized by Innovedge Club'::text)
            else config->'tagline'
          end
        ),
        '{coordinators}',
        '[]'::jsonb
      ),
      '{eventDate}',
      case
        when config->>'eventDate' is null or config->>'eventDate' = '2026-12-28'
          then to_jsonb('2027-01-05'::text)
        else config->'eventDate'
      end
    ),
    '{venue}',
    case
      when config->>'venue' is null or config->>'venue' = 'Innovation Atrium & Block C Labs'
        then to_jsonb('SNPSU, A Block and B Block'::text)
      else config->'venue'
    end
  ),
  '{description}',
  case
    when config->>'description' is null or config->>'description' like '%live engineering prototypes%'
      then to_jsonb('Official web portal for Project Expo 2027, organized by Innovedge Club, bringing together students, volunteers, judges, and administrators from registration to evaluation and certification.'::text)
    else config->'description'
  end
),
certificate_settings = jsonb_set(
  jsonb_set(
    jsonb_set(
      certificate_settings,
      '{eventName}',
      case
        when certificate_settings->>'eventName' is null or certificate_settings->>'eventName' = 'Innovnexus Project Expo'
          then to_jsonb('Project Expo 2027'::text)
        else certificate_settings->'eventName'
      end
    ),
    '{issuerLine}',
    case
      when certificate_settings->>'issuerLine' is null or certificate_settings->>'issuerLine' = 'Innovedge Club · Department Project Expo'
        then to_jsonb('Organized by Innovedge Club'::text)
      else certificate_settings->'issuerLine'
    end
  ),
  '{bodyText}',
  case
    when certificate_settings->>'bodyText' is null or certificate_settings->>'bodyText' like '%Innovnexus%'
      then to_jsonb('has successfully participated in Project Expo 2027, organized by Innovedge Club.'::text)
    else certificate_settings->'bodyText'
  end
)
where id = 'default';
