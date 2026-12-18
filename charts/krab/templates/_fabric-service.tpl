{{- define "krab.managedFabricRuntimeClassName" -}}
{{- default (printf "%s-fabric" .Release.Name) .Values.fabricService.managedRuntimeClassName -}}
{{- end -}}

{{- define "krab.fabricHandler" -}}
kata-qemu-nvidia-fabric-runtime-rs{{ with (index .Values "kata-deploy").env.multiInstallSuffix }}-{{ . }}{{ end }}
{{- end -}}

{{- define "krab.checkFabricHandler" -}}
{{- $class := .class -}}
{{- if and $class (ne $class.handler .handler) -}}
{{- $annotations := $class.metadata.annotations | default dict -}}
{{- $reason := printf "RuntimeClass %s has immutable handler %q, but this upgrade requires %q." $class.metadata.name $class.handler .handler -}}
{{- if or (ne (index $annotations "meta.helm.sh/release-name") .release.Name) (ne (index $annotations "meta.helm.sh/release-namespace") .release.Namespace) -}}
{{- fail (printf "%s Cannot verify release ownership. Choose a different fabricService.managedRuntimeClassName." $reason) -}}
{{- end -}}
{{- fail (printf "%s When safe to interrupt new pod admission for this class, run `kubectl delete runtimeclass %s` and retry the Helm upgrade." $reason $class.metadata.name) -}}
{{- end -}}
{{- end -}}

{{- define "krab.fabricRuntimeClass" -}}
{{- $kata := index .Values "kata-deploy" -}}
{{- if not (and $kata.enabled (dig "shims" "qemu-nvidia-cpu-runtime-rs" "enabled" false $kata)) -}}
{{- fail "Enable Kata's NVIDIA CPU shim or specify fabricService.runtimeClassName" -}}
{{- end -}}
{{- if ne $kata.deploymentMode "job" -}}
{{- fail "KRAB's fabric runtime requires kata-deploy.deploymentMode=job" -}}
{{- end -}}
{{- if not (has "erofs" $kata.snapshotter.setup) -}}
{{- fail "KRAB's fabric service requires the EROFS snapshotter, including when GPU tenants use Nydus" -}}
{{- end -}}
apiVersion: node.k8s.io/v1
kind: RuntimeClass
metadata:
  name: {{ include "krab.managedFabricRuntimeClassName" . }}
handler: {{ include "krab.fabricHandler" . }}
overhead:
  podFixed:
    {{- index (fromYaml (include "kata-deploy.runtimeClassConfigs" .)) "qemu-nvidia-cpu-runtime-rs" | toYaml | nindent 4 }}
scheduling:
  nodeSelector:
    kubernetes.io/arch: amd64
    katacontainers.io/kata-runtime: "true"
    kata.feature.node.kubernetes.io/managed-fabric: "true"
    {{ include "kata-deploy.instanceMarkerLabel" (dict "Values" $kata) }}: "true"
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
