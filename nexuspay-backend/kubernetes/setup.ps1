Write-Host "Setting up NexusPay Kubernetes environment..."

# Get the directory of the current script
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -Path $ScriptDir

# 1. Create ConfigMaps for Grafana from existing folders
Write-Host "Creating ConfigMaps for Grafana..."
kubectl create configmap grafana-datasources --from-file=grafana/provisioning/datasources/ --dry-run=client -o yaml | kubectl apply -f -
kubectl create configmap grafana-dashboards-provisioner --from-file=grafana/provisioning/dashboards/ --dry-run=client -o yaml | kubectl apply -f -
kubectl create configmap grafana-dashboards-json --from-file=grafana/dashboards/ --dry-run=client -o yaml | kubectl apply -f -

# 2. Apply all Kubernetes manifests
Write-Host "Applying Kubernetes manifests..."
kubectl apply -f postgres.yaml
kubectl apply -f redis.yaml
kubectl apply -f kafka.yaml
kubectl apply -f backend-config.yaml
kubectl apply -f backend-deployment.yaml
kubectl apply -f prometheus.yaml
kubectl apply -f grafana.yaml
kubectl apply -f ingress.yaml
kubectl apply -f frontend.yaml

Write-Host "Deployment completed!"
Write-Host "Please add the following to your C:\Windows\System32\drivers\etc\hosts file:"
Write-Host "127.0.0.1 api.nexuspay.local grafana.nexuspay.local"
