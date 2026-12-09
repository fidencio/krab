{{- define "krab.managedFabricRuntimeClassName" -}}
{{- default (printf "%s-fabric" .Release.Name) .Values.fabricService.managedRuntimeClassName -}}
{{- end -}}

{{- define "krab.fabricServiceEnabled" -}}
{{- if hasKey .Values.fabricService "enabled" -}}
  {{- if .Values.fabricService.enabled }}true{{ end -}}
{{- else -}}
  {{- $provisioner := index .Values "kata-device-provisioner" -}}
  {{- if dig "enabled" .Values.nvidia.enabled $provisioner -}}
    {{- range $profile := $provisioner.profiles -}}
      {{- $bindFabric := dig "bindFabric" (dig "bindFabric" false $provisioner) $profile -}}
      {{- $ccMode := dig "ccMode" (dig "ccMode" "off" $provisioner) $profile -}}
      {{- if and $profile.enabled $bindFabric (ne (toString $ccMode) "ppcie") -}}
        {{- print "true" -}}
        {{- break -}}
      {{- end -}}
    {{- end -}}
  {{- end -}}
{{- end -}}
{{- end -}}
