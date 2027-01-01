package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/joho/godotenv"
	_ "github.com/lib/pq"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/reflection"

	"inkwell/server/internal/workspace"
	"inkwell/server/internal/workspace/config"
	"inkwell/server/internal/workspace/handler"
	"inkwell/server/internal/workspace/orgcleanup"
	"inkwell/server/internal/workspace/repository"
	"inkwell/server/internal/workspace/service"
	"inkwell/server/pkg/database"
	"inkwell/server/pkg/erasure"
	"inkwell/server/pkg/events"
	billingpb "inkwell/server/pkg/grpc/billing"
	scriptspb "inkwell/server/pkg/grpc/scripts"
	workspacepb "inkwell/server/pkg/grpc/workspace"
	"inkwell/server/pkg/grpclimits"
	"inkwell/server/pkg/grpcmeta"
	"inkwell/server/pkg/outbox"
)

func main() {
	if err := godotenv.Load(); err != nil {
		log.Printf("Warning: could not load .env: %v", err)
	}

	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("Failed to load config: %v", err)
	}

	dbCfg := &database.Config{
		Host:     cfg.DatabaseConfig.Host,
		Port:     cfg.DatabaseConfig.Port,
		User:     cfg.DatabaseConfig.User,
		Password: cfg.DatabaseConfig.Password,
		Name:     cfg.DatabaseConfig.Name,
		SSLMode:  cfg.DatabaseConfig.SSLMode,
	}

	db, err := database.Connect(dbCfg)
	if err != nil {
		log.Fatalf("Failed to connect to database: %v", err)
	}
	defer db.Close()

	if err := database.RunMigrations(db, "internal/workspace/migrations"); err != nil {
		log.Fatalf("Failed to run migrations: %v", err)
	}

	// Bring the hosted category list in line with the shared file. Migration
	// 000001 seeded it once and then drifted from the desktop's copy; upserting
	// on boot means the file is the only place a category is described.
	if err := workspace.SeedCategories(context.Background(), db); err != nil {
		log.Fatalf("Failed to seed categories: %v", err)
	}

	repo := repository.NewWorkspaceRepository(db)
	svc := service.NewWorkspaceService(repo)
	h := handler.NewWorkspaceHandler(svc)

	stopCleanup, err := startOrgCleanup(cfg, db)
	if err != nil {
		log.Fatalf("Failed to start organization cleanup: %v", err)
	}
	defer stopCleanup()

	grpcServer := grpc.NewServer(append(grpclimits.ServerOptions(), grpc.UnaryInterceptor(grpcmeta.ServerInterceptor("workspace")))...)
	workspacepb.RegisterWorkspaceServiceServer(grpcServer, h)
	erasure.Register(grpcServer, repository.EraseUser(db))
	reflection.Register(grpcServer)

	listener, err := net.Listen("tcp", fmt.Sprintf(":%s", cfg.GRPCPort))
	if err != nil {
		log.Fatalf("Failed to listen on port %s: %v", cfg.GRPCPort, err)
	}

	go func() {
		log.Printf("Workspace service starting on port %s", cfg.GRPCPort)
		if err := grpcServer.Serve(listener); err != nil {
			log.Fatalf("Failed to serve: %v", err)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit

	log.Println("Shutting down workspace service...")
	grpcServer.GracefulStop()
	log.Println("Workspace service stopped")
}

// startOrgCleanup runs the job that deletes long-unpaid organizations when it is
// switched on, and returns a function that stops it.
func startOrgCleanup(cfg *config.Config, db *sql.DB) (func(), error) {
	ob := outbox.NewPostgresStore(db, orgcleanup.OutboxTable)
	store := orgcleanup.NewPostgresStore(db, ob)
	if !cfg.DeleteUnpaidOrgs {
		return func() {}, store.ClearAll(context.Background())
	}
	// Without Kafka the warnings go nowhere, and without SMTP the notifications
	// service only logs them.
	if strings.TrimSpace(cfg.KafkaBrokers) == "" || strings.TrimSpace(cfg.SMTPHost) == "" {
		return nil, errors.New("DELETE_UNPAID_ORGS needs KAFKA_BROKERS and SMTP_HOST, so owners are warned by email first")
	}
	dial := func(addr, name string) (*grpc.ClientConn, error) {
		return grpc.NewClient(addr, grpc.WithTransportCredentials(insecure.NewCredentials()), grpc.WithUnaryInterceptor(grpcmeta.ClientInterceptor(name)))
	}
	billingConn, err := dial(cfg.BillingServiceURL, "billing")
	if err != nil {
		return nil, err
	}
	scriptsConn, err := dial(cfg.ScriptsServiceURL, "scripts")
	if err != nil {
		return nil, err
	}

	publisher := events.NewKafkaPublisher(strings.Split(cfg.KafkaBrokers, ","))
	ctx, cancel := context.WithCancel(context.Background())
	poller := outbox.NewPoller(ob, publisher, 10*time.Second, 50)
	go poller.Run(ctx)
	cleaner := orgcleanup.New(store,
		orgcleanup.BillingClient{Client: billingpb.NewBillingServiceClient(billingConn)},
		orgcleanup.ProjectsClient{Client: scriptspb.NewScriptsServiceClient(scriptsConn)},
	)
	go cleaner.Run(ctx, 24*time.Hour)
	log.Println("Unpaid organizations will be deleted after a warning period")

	return func() {
		cancel()
		cleaner.Wait()
		poller.Wait()
		_ = publisher.Close()
		_ = billingConn.Close()
		_ = scriptsConn.Close()
	}, nil
}

func loggingInterceptor(ctx context.Context, req interface{}, info *grpc.UnaryServerInfo, handler grpc.UnaryHandler) (interface{}, error) {
	log.Printf("gRPC: %s", info.FullMethod)
	resp, err := handler(ctx, req)
	if err != nil {
		log.Printf("gRPC error [%s]: %v", info.FullMethod, err)
	}
	return resp, err
}
